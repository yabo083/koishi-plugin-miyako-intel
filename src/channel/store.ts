import fs from 'node:fs/promises'
import path from 'node:path'

export interface ChannelCredential {
  accountToken: string
  nickname?: string
  updatedAt: number
}

/**
 * 账号 token 只落盘到 data/miyako-intel/channel-auth.json：
 * - 不写配置、不打日志；
 * - POSIX 下 chmod 600；
 * - 文件里只有账号 token 和昵称，没有密码。
 */
export class ChannelTokenStore {
  constructor(private readonly file: string, private readonly logger?: { warn: (message: string) => void }) {}

  async read(): Promise<ChannelCredential | undefined> {
    try {
      const raw = await fs.readFile(this.file, 'utf8')
      const data = JSON.parse(raw) as ChannelCredential
      if (!data || typeof data.accountToken !== 'string' || !data.accountToken) return undefined
      return data
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        this.logger?.warn(`读取动态频道登录状态失败：${(error as Error)?.message || error}`)
      }
      return undefined
    }
  }

  async write(credential: ChannelCredential): Promise<void> {
    await fs.mkdir(path.dirname(this.file), { recursive: true })
    const temporary = `${this.file}.${process.pid}.tmp`
    await fs.writeFile(temporary, JSON.stringify(credential), 'utf8')
    if (process.platform !== 'win32') await fs.chmod(temporary, 0o600).catch(() => {})
    await fs.rename(temporary, this.file)
  }

  async clear(): Promise<void> {
    await fs.rm(this.file, { force: true })
  }
}
