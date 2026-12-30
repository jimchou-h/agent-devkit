import path from 'node:path'

export const passPrefix = 'test:pass '

export default async function* report(source) {
  for await (const {type,data} of source) {
    if (type !== 'test:pass' || data.skip || data.todo || data.details?.type !== 'test' ||
        !data.line || !path.isAbsolute(data.file ?? '')) continue
    const file = path.relative(process.cwd(), data.file).split(path.sep).join('/')
    yield passPrefix + JSON.stringify([file, data.name]) + '\n'
  }
}
