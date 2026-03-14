const EventEmitter = require('events');
const emitter = new EventEmitter();

function publishLog(log) {
  if (!log) return;
  // ensure created_at present
  log.created_at = log.created_at || new Date().toISOString();
  // emit a copy to avoid external mutation
  emitter.emit('log', Object.assign({}, log));
}

module.exports = { emitter, publishLog };
