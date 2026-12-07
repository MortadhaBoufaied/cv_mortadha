'use strict';

let queue = Promise.resolve();
let pending = 0;
let pendingBytes = 0;
const MAX_PENDING_MUTATIONS = 100;
const MAX_PENDING_BYTES = 16_000_000;

function enqueueMutation(task, byteWeight = 0) {
  if (typeof task !== 'function') return Promise.reject(new TypeError('A mutation task is required.'));
  const weight = Number.isFinite(Number(byteWeight)) ? Math.max(0, Math.min(8_000_000, Number(byteWeight))) : 0;
  if (pending >= MAX_PENDING_MUTATIONS || pendingBytes + weight > MAX_PENDING_BYTES) {
    const error = new Error('The server is busy processing updates. Please retry shortly.');
    error.statusCode = 503;
    return Promise.reject(error);
  }
  pending += 1;
  pendingBytes += weight;
  const current = queue.then(task);
  const settled = current.finally(() => {
    pending = Math.max(0, pending - 1);
    pendingBytes = Math.max(0, pendingBytes - weight);
  });
  // Keep the internal chain fulfilled so one failed mutation never blocks later work.
  queue = settled.catch((error) => {
    console.error('[mutation-queue] task failed:', error && error.message ? error.message : error);
  });
  return settled;
}

function queueState() {
  return { pending, pendingBytes, maxPending: MAX_PENDING_MUTATIONS, maxPendingBytes: MAX_PENDING_BYTES };
}

module.exports = { enqueueMutation, queueState };
