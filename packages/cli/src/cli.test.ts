// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { run } from './main'

let dir: string
let out: string[]

const cli = async (...argv: string[]) => {
  out = []
  const code = await run(argv, { cwd: dir, out: (s) => out.push(s), err: (s) => out.push(s) })
  return { code, text: out.join('\n') }
}
const read = (f: string) => readFile(join(dir, f), 'utf8')
const replace = async (f: string, a: string, b: string) => {
  const t = await read(f)
  expect(t).toContain(a)
  await writeFile(join(dir, f), t.replace(a, b))
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'inkwell-cli-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('inkwell CLI', () => {
  it('没有 .inkwell/ 时提示先 init', async () => {
    await expect(cli('ls')).rejects.toThrow(/inkwell init/)
  })

  it('导入、检出、两个身份并发修改、同步', async () => {
    await cli('init')
    await writeFile(join(dir, 'a.md'), '# 周报\n\n进度一\n\n进度二\n')
    expect((await cli('sync', 'a.md', '--as', 'Claude Code')).text).toMatch(/已导入为新文档 d_/)
    const id = /inkwell: (\S+)/.exec(await read('a.md'))![1]!
    expect((await cli('ls')).text).toContain(`${id}\t周报`)

    // 另一个工作副本，记在真人名下
    await cli('checkout', id, 'b.md', '--as', '张三', '--human')
    await replace('b.md', '进度二', '进度二：完成')
    await cli('sync', 'b.md')

    await replace('a.md', '进度一', '进度一：进行中')
    const r = await cli('sync', 'a.md')
    expect(r.code).toBe(0)
    expect(r.text).toContain('期间别人的修改 1 处')
    expect(r.text).toContain('（张三）')
    expect(r.text).toContain('本地文件已更新')
    const a = await read('a.md')
    expect(a).toContain('进度一：进行中')
    expect(a).toContain('进度二：完成')

    expect((await cli('status')).text).toMatch(/b\.md\t.*\t张三\t文档有新修改/)
    expect((await cli('cat', id)).text).toContain('进度一：进行中')
  })

  it('重叠时退出码为 2', async () => {
    await cli('init')
    await writeFile(join(dir, 'a.md'), '一句话\n')
    await cli('sync', 'a.md', '--as', 'A')
    const id = /inkwell: (\S+)/.exec(await read('a.md'))![1]!
    await cli('checkout', id, 'b.md', '--as', 'B')
    await replace('b.md', '一句话', '一句话，B 加的')
    await cli('sync', 'b.md')
    await replace('a.md', '一句话', 'A 改的一句话')
    const r = await cli('sync', 'a.md')
    expect(r.code).toBe(2)
    expect(r.text).toContain('重叠')
  })

  it('inkwell.config 声明的自定义元素能往返', async () => {
    await cli('init')
    await writeFile(
      join(dir, 'inkwell.config.mjs'),
      `export default { blocks: [{ name: 'progress', attrs: { value: { type: 'number', default: 0 } }, agent: { description: '进度条' } }] }\n`,
    )
    await writeFile(join(dir, 'a.md'), '标题\n\n::progress{value=40}\n')
    await cli('sync', 'a.md', '--as', 'A')
    await replace('a.md', 'value=40', 'value=80')
    const r = await cli('sync', 'a.md')
    expect(r.text).toContain('修改')
    expect(await read('a.md')).toContain('::progress{value=80}')
    expect((await cli('manual')).text).toContain('进度条')
  })
})
