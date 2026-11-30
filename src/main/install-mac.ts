import { execFile } from 'node:child_process'
import { mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

/**
 * Replaces the installed `bundlePath` (…/Tessera.app) with the application inside the disk image.
 * The new bundle is staged next to the installed one and checked before the swap, so a failure at
 * any step leaves the installed application as it was. Safe while the application is running: the
 * caller relaunches afterwards.
 */
export async function installFromDmg(dmgPath: string, bundlePath: string, appId: string): Promise<void> {
  const mount = await mkdtemp(join(tmpdir(), 'tessera-dmg-'))
  // staged on the installed bundle's volume, so the swap below is two renames, not a copy
  const staged = `${bundlePath}.update`
  const previous = `${bundlePath}.old`
  let mounted = false
  try {
    await run('hdiutil', ['attach', dmgPath, '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mount])
    mounted = true
    const name = (await readdir(mount)).find((f) => f.endsWith('.app'))
    if (!name) throw new Error('The downloaded disk image has no application in it.')

    await rm(staged, { recursive: true, force: true })
    await run('ditto', [join(mount, name), staged])

    // catches a truncated or damaged download and an image of something else. It does not prove who
    // built it: releases are ad-hoc signed, so the HTTPS download from GitHub is the trust anchor.
    await run('codesign', ['--verify', '--deep', '--strict', staged])
    const id = (await run('plutil', ['-extract', 'CFBundleIdentifier', 'raw', join(staged, 'Contents/Info.plist')])).stdout.trim()
    if (id !== appId) throw new Error(`The downloaded application is ${id}, not ${appId}.`)

    await rm(previous, { recursive: true, force: true })
    await rename(bundlePath, previous)
    try {
      await rename(staged, bundlePath)
    } catch (err) {
      await rename(previous, bundlePath) // put the installed application back
      throw err
    }
    await rm(previous, { recursive: true, force: true })
  } finally {
    await rm(staged, { recursive: true, force: true })
    if (mounted) await run('hdiutil', ['detach', mount, '-force']).catch((err) => console.warn('[tessera] could not unmount the update image', err))
    await rm(mount, { recursive: true, force: true })
  }
}
