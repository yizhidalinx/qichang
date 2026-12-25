'use strict'
// Keep the shared index independent of WeChat subpackage loading and of local user data.
const fs = require('node:fs')
const path = require('node:path')
const lib = require('../miniprogram/travel/lib')

function references(sources) {
  return sources.map(({ org, title, url, date, for: topic }) => ({ org, title, url, date, for: topic }))
}
function build() {
  const places = lib.places.map(({ id, name, city, tag, spot, address, talk, ticket, sources }) =>
    ({ id, name, city, tag, spot, address, talk, ticket, sources: references(sources) }))
  const routes = lib.routes.map(({ id, name, stops, tag, note, excerpt, sources }) =>
    ({ id, name, ids: stops.map(stop => stop.id), days: stops.map(stop => stop.day), tag, note, excerpt, sources: references(sources) }))
  return { places, routes }
}
function source() {
  const { places, routes } = build()
  const lines = list => list.map(row => '  ' + JSON.stringify(row)).join(',\n')
  return "'use strict'\n// Generated from travel/lib by node tools/build-yanbian-lite.js\n" +
    'const places = [\n' + lines(places) + '\n]\nconst routes = [\n' + lines(routes) +
    '\n]\nmodule.exports = { places, routes }\n'
}
if (require.main === module) {
  const output = path.resolve(__dirname, '../miniprogram/core/yanbian-lite.js')
  const data = source()
  fs.writeFileSync(output, data)
  console.log('yanbian-lite.js', Buffer.byteLength(data), 'bytes')
}
module.exports = { build, source }
