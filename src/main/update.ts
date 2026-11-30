import { app, net, shell } from 'electron'
import { createWriteStream } from 'node:fs'
import { access, constants, mkdtemp, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { APP_ID, macInstallerUrl, newerRelease, RELEASES_REPO, type UpdateInfo } from '@shared/update'
import { installFromDmg } from './install-mac'

const TIMEOUT_MS = 10_000
/** the installer is ~130 MB: enough for a slow line, short enough that a stalled one gives up */
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000

let installing: Promise<void> | null = null

/**
 * Downloads the latest release, replaces this application with it and relaunches. Where Tessera
 * cannot replace itself (Windows, Linux) it opens the release page; when the automatic route fails
 * it opens the page too and rejects with the reason.
 */
export function installUpdate(): Promise<void> {
  installing ??= downloadAndInstall().finally(() => (installing = null)) // a second click joins the running update
  return installing
}

async function downloadAndInstall(): Promise<void> {
  // asked again here: what gets installed never comes from the renderer
  const update = await checkUpdate()
  if (!update) return
  if (process.platform !== 'darwin') return void shell.openExternal(update.url)

  const tmp = await mkdtemp(join(app.getPath('temp'), 'tessera-update-'))
  try {
    // …/Tessera.app/Contents/MacOS/Tessera
    const bundle = resolve(app.getPath('exe'), '../../..')
    if (!bundle.endsWith('.app')) throw new Error(`${bundle} is not an application bundle`)
    // fails before the download when Tessera runs from a read-only place (its disk image, App Translocation)
    await access(dirname(bundle), constants.W_OK)

    const res = await net.fetch(macInstallerUrl(update.version, process.arch), { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
    if (!res.ok || !res.body) throw new Error(`GitHub answered ${res.status}`)
    const dmg = join(tmp, 'Tessera.dmg')
    await pipeline(Readable.fromWeb(res.body as ReadableStream), createWriteStream(dmg))
    await installFromDmg(dmg, bundle, APP_ID)
  } catch (err) {
    console.warn('[tessera] automatic update failed', err)
    void shell.openExternal(update.url) // the manual route still works
    throw new Error(`Tessera ${update.version} could not be installed automatically (${err instanceof Error ? err.message : String(err)}). Its download page was opened instead.`)
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
  app.relaunch()
  app.quit() // the normal quit path: sessions close, the window saves its state
}

/** Asks GitHub for the latest release; null when up to date, in dev builds, or when GitHub can't be reached. */
export async function checkUpdate(): Promise<UpdateInfo | null> {
  // dev builds report package.json's version, which CI never bumps: every release would look new
  if (!app.isPackaged) return null
  try {
    const res = await net.fetch(`https://api.github.com/repos/${RELEASES_REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
    const { tag_name } = (await res.json()) as { tag_name?: unknown }
    return newerRelease(app.getVersion(), tag_name)
  } catch (err) {
    console.warn('[tessera] update check failed', err) // offline or rate-limited: no badge, try again later
    return null
  }
}
