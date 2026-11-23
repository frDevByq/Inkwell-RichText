import { run } from './main'

run(process.argv.slice(2), {
  cwd: process.cwd(),
  out: (s) => process.stdout.write(`${s}\n`),
  err: (s) => process.stderr.write(`${s}\n`),
}).then(
  (code) => {
    process.exitCode = code
  },
  (e: unknown) => {
    process.stderr.write(`inkwell: ${e instanceof Error ? e.message : String(e)}\n`)
    process.exitCode = 1
  },
)
