'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.CVBUILDR_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cvbuildr-designs-'));
const { listDesigns, createDesign, updateDesign, deleteDesign } = require('../../app/src/server/services/design.service');

const admin = { id: 'usr_admin', role: 'ADMIN' };
const alice = { id: 'usr_alice', role: 'USER' };
const bob = { id: 'usr_bob', role: 'USER' };
const look = (name, base = { kind: 'generated', id: 'pro-009-navy-right-rail' }) => ({
  name, base, colors: { primary: '#123456', secondary: '#eeeeee', dark: '#000000' }, styleSettings: { variant: 'colored', font: 'georgia' }
});

test('admin designs are public, user designs stay private to their owner', () => {
  const db = {};
  assert.equal(createDesign(db, admin, look('Admin look', { kind: 'template', id: 'legacy-sidebar' })).status, 201);
  assert.equal(createDesign(db, alice, look('Alice look')).status, 201);
  const names = (user) => listDesigns(db, user).body.designs.map((design) => design.name);
  assert.deepEqual(names(null), ['Admin look']);
  assert.deepEqual(names(bob), ['Admin look']);
  assert.deepEqual(names(alice), ['Alice look', 'Admin look']);
  const forAlice = listDesigns(db, alice).body.designs;
  assert.equal(forAlice[0].mine, true);
  assert.equal(forAlice[0].ownerRole, 'USER');
  assert.equal(forAlice[0].createdBy, 'user');
  assert.equal(forAlice[1].owner, 'admin');
  assert.equal(forAlice[1].ownerRole, 'ADMIN');
  assert.equal(forAlice[1].createdBy, 'admin');
  assert.equal(forAlice[1].canDelete, false);
  assert.ok(!('ownerId' in forAlice[0]), 'owner ids are not exposed');
});

test('only the owner (or the admin, for admin designs) can delete a design', () => {
  const db = {};
  const adminDesign = createDesign(db, admin, look('Admin look')).body.design;
  const aliceDesign = createDesign(db, alice, look('Alice look')).body.design;
  assert.equal(deleteDesign(db, bob, aliceDesign.id).status, 404);
  assert.equal(deleteDesign(db, alice, adminDesign.id).status, 404);
  assert.equal(deleteDesign(db, admin, aliceDesign.id).status, 404);
  assert.equal(deleteDesign(db, alice, aliceDesign.id).status, 200);
  assert.equal(deleteDesign(db, admin, adminDesign.id).status, 200);
  assert.equal(db.designs.length, 0);
});

test('admins can edit published designs and users cannot change them', () => {
  const db = {};
  const saved = createDesign(db, admin, look('Published look')).body.design;
  const next = look('Updated published look', { kind: 'template', id: 'manuscript' });
  assert.equal(updateDesign(db, alice, saved.id, next).status, 404);
  assert.equal(updateDesign(db, admin, 'missing', next).status, 404);
  assert.equal(updateDesign(db, admin, saved.id, { ...next, name: '' }).status, 400);
  const updated = updateDesign(db, admin, saved.id, next);
  assert.equal(updated.status, 200);
  assert.equal(updated.body.design.name, next.name);
  assert.deepEqual(updated.body.design.base, next.base);
  assert.deepEqual(updated.body.design.colors, next.colors);
  assert.ok(updated.body.design.updatedAt);
  assert.deepEqual(listDesigns(db, null).body.designs.map((design) => design.name), [next.name]);
});

test('designs are validated', () => {
  const db = {};
  assert.equal(createDesign(db, alice, look('')).status, 400);
  assert.equal(createDesign(db, alice, look('x'.repeat(61))).status, 400);
  assert.equal(createDesign(db, alice, look('Bad base', { kind: 'template', id: 'unknown' })).status, 400);
  assert.equal(createDesign(db, alice, look('Bad base', { kind: 'script', id: 'x' })).status, 400);
  const saved = createDesign(db, alice, { ...look('Colors'), colors: { primary: 'red;background:url(x)' }, styleSettings: { font: 'comic' } }).body.design;
  assert.equal(saved.colors.primary, '');
  assert.equal(saved.styleSettings.font, 'inter');
});
