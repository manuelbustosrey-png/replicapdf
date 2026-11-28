import { Capacitor } from '@capacitor/core'
import { Browser } from '@capacitor/browser'
import { App } from '@capacitor/app'
import { api } from './api'
import { compareVersions } from './format'
import type { VersionInfo } from '../types'

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.5'

export function isNative(): boolean {
  try {
    return Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

export async function currentAppVersion(): Promise<string> {
  if (!isNative()) return APP_VERSION
  try {
    const info = await App.getInfo()
    return info.version || APP_VERSION
  } catch {
    return APP_VERSION
  }
}

export async function openExternal(url: string): Promise<void> {
  if (isNative()) {
    await Browser.open({ url })
  } else {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

export interface UpdateCheck {
  available: boolean
  latest: string
  current: string
  url: string
  notes: string
  source: 'github' | 'server' | 'none'
}

const CACHE_KEY = 'replicapdf.update.check'
const CACHE_MS = 15 * 60 * 1000

interface GithubRelease {
  tag_name?: string
  name?: string
  body?: string
  html_url?: string
  assets?: Array<{ name?: string; browser_download_url?: string }>
}

async function fromGithub(repo: string, current: string): Promise<UpdateCheck | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    })
    if (!res.ok) return null
    const release = (await res.json()) as GithubRelease
    const latest = (release.tag_name || release.name || '').trim()
    if (!latest) return null
    const apk = release.assets?.find((a) => (a.name || '').toLowerCase().endsWith('.apk'))
    return {
      available: compareVersions(latest, current) > 0,
      latest,
      current,
      url: apk?.browser_download_url || release.html_url || '',
      notes: release.body || '',
      source: 'github',
    }
  } catch {
    return null
  }
}

export async function checkForUpdates(
  info?: VersionInfo | null,
  force = false,
): Promise<UpdateCheck | null> {
  const current = await currentAppVersion()
  if (force) localStorage.removeItem(CACHE_KEY)
  let serverInfo = info
  if (!serverInfo) {
    try {
      serverInfo = await api.version()
    } catch {
      serverInfo = null
    }
  }

  const repo = (import.meta.env.VITE_GITHUB_REPO || serverInfo?.github_repo || '').trim()
  if (isNative() && repo) {
    const cached = localStorage.getItem(CACHE_KEY)
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as { at: number; data: UpdateCheck }
        if (Date.now() - parsed.at < CACHE_MS) return parsed.data
      } catch {
        /* ignore */
      }
    }
    const result = await fromGithub(repo, current)
    if (result) {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data: result }))
      return result
    }
  }

  const serverVersion = (serverInfo?.version || '').trim()
  if (serverVersion && compareVersions(serverVersion, current) > 0) {
    return {
      available: true,
      latest: serverVersion,
      current,
      url: serverInfo?.apk_url || '',
      notes: serverInfo?.notes || '',
      source: 'server',
    }
  }

  return {
    available: false,
    latest: serverVersion || current,
    current,
    url: serverInfo?.apk_url || '',
    notes: '',
    source: serverVersion ? 'server' : 'none',
  }
}
