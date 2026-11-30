import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { installFromDmg } from './install-mac'

const APP_ID = 'dev.tessera.app'
const EXECUTABLE = 'Contents/MacOS/Tessera'

/** A minimal ad-hoc signed .app whose executable prints `marker`. */
function fakeApp(dir: string, marker: string, id = APP_ID): string {
  const bundle = join(dir, 'Tessera.app')
  rmSync(bundle, { recursive: true, force: true })
  mkdirSync(join(bundle, 'Contents/MacOS'), { recursive: true })
  writeFileSync(
    join(bundle, 'Contents/Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleExecutable</key><string>Tessera</string></dict></plist>`
  )
  writeFileSync(join(bundle, EXECUTABLE), `#!/bin/sh\necho ${marker}\n`, { mode: 0o755 })
  execFileSync('codesign', ['--force', '--sign', '-', bundle])
  return bundle
}

const marker = (bundle: string) => readFileSync(join(bundle, EXECUTABLE), 'utf8')

describe.runIf(process.platform === 'darwin')('installFromDmg', () => {
  let dir: string
  let installed: string
  const dmg = (name: string) => join(dir, `${name}.dmg`)

  /** `hdiutil create` takes seconds, so the images are built once for the whole file. */
  function buildDmg(name: string, id?: string, tamper = false): void {
    const src = join(dir, `src-${name}`)
    mkdirSync(src)
    const bundle = fakeApp(src, name, id)
    if (tamper) writeFileSync(join(bundle, EXECUTABLE), '#!/bin/sh\necho tampered\n') // after signing
    execFileSync('hdiutil', ['create', '-quiet', '-srcfolder', src, dmg(name)])
  }

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'tessera-install-test-'))
    mkdirSync(join(dir, 'Applications'))
    buildDmg('new')
    buildDmg('other', 'com.example.other')
    buildDmg('broken', undefined, true)
  }, 60_000)
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  beforeEach(() => {
    installed = fakeApp(join(dir, 'Applications'), 'old')
  })

  it('replaces the installed bundle with the one inside the disk image', async () => {
    await installFromDmg(dmg('new'), installed, APP_ID)

    expect(marker(installed)).toContain('echo new')
    expect(existsSync(`${installed}.update`)).toBe(false)
    expect(existsSync(`${installed}.old`)).toBe(false)
    // and the image is unmounted again
    expect(execFileSync('hdiutil', ['info'], { encoding: 'utf8' })).not.toContain('tessera-dmg-')
  })

  it('keeps the installed bundle when the image holds another application', async () => {
    await expect(installFromDmg(dmg('other'), installed, APP_ID)).rejects.toThrow(/com\.example\.other/)

    expect(marker(installed)).toContain('echo old')
    expect(existsSync(`${installed}.update`)).toBe(false)
  })

  it('keeps the installed bundle when the downloaded bundle fails signature verification', async () => {
    await expect(installFromDmg(dmg('broken'), installed, APP_ID)).rejects.toThrow(/codesign/)

    expect(marker(installed)).toContain('echo old')
  })
})
