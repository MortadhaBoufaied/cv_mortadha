'use strict';

/* Saved designs ("looks"): a base design from the catalog plus colors and font.
   - Designs saved by the admin are public: every user sees them in the Studio.
   - Designs saved by a user are private to that user.
   The built-in catalog (code) is also published under the admin; only designs
   created from the Studio are stored here. */

const { now, id } = require('../models/database');
const { sanitizeHexColor } = require('../utils/sanitize');

const TEMPLATE_IDS = new Set(['aurora', 'minimal', 'sapphire', 'emerald', 'noir', 'classic', 'legacy-sectionline', 'legacy-sidebar', 'manuscript']);
const GENERATED_ID = /^pro-\d{3}-[a-z0-9-]{1,60}$/;
const FONTS = new Set(['inter', 'segoe', 'arial', 'georgia']);
const MAX_USER_DESIGNS = 40;
const MAX_ADMIN_DESIGNS = 200;

function response(status, body) {
  return { status, body };
}

function designs(db) {
  if (!Array.isArray(db.designs)) db.designs = [];
  return db.designs;
}

function forResponse(design, user) {
  const mine = Boolean(user && design.ownerId === user.id);
  return {
    id: design.id,
    name: design.name,
    base: design.base,
    colors: design.colors,
    styleSettings: design.styleSettings,
    owner: design.ownerRole === 'ADMIN' ? 'admin' : 'user',
    ownerRole: design.ownerRole,
    createdBy: design.ownerRole === 'ADMIN' ? 'admin' : 'user',
    mine,
    canDelete: mine || Boolean(user && user.role === 'ADMIN' && design.ownerRole === 'ADMIN'),
    createdAt: design.createdAt,
    updatedAt: design.updatedAt
  };
}

function listDesigns(db, user) {
  const visible = designs(db).filter((design) => design.visibility === 'public' || (user && design.ownerId === user.id));
  // The person's own designs first, then admin designs; newest first inside each group.
  visible.sort((a, b) => {
    const aMine = user && a.ownerId === user.id ? 0 : 1;
    const bMine = user && b.ownerId === user.id ? 0 : 1;
    return aMine - bMine || String(b.createdAt).localeCompare(String(a.createdAt));
  });
  return response(200, { designs: visible.map((design) => forResponse(design, user)) });
}

function validate(body = {}) {
  const name = String(body.name || '').replace(/\s+/g, ' ').trim();
  if (!name || name.length > 60) return { error: 'Give the design a name of 1 to 60 characters.' };
  const kind = body.base?.kind;
  const baseId = String(body.base?.id || '');
  if (kind === 'template' ? !TEMPLATE_IDS.has(baseId) : kind === 'generated' ? !GENERATED_ID.test(baseId) : true) {
    return { error: 'The design is based on an unknown layout.' };
  }
  const colors = {
    primary: sanitizeHexColor(body.colors?.primary),
    secondary: sanitizeHexColor(body.colors?.secondary),
    dark: sanitizeHexColor(body.colors?.dark)
  };
  const variant = body.styleSettings?.variant === 'colored' ? 'colored' : 'default';
  const font = FONTS.has(body.styleSettings?.font) ? body.styleSettings.font : 'inter';
  return { value: { name, base: { kind, id: baseId }, colors, styleSettings: { variant, font } } };
}

function createDesign(db, user, body) {
  const checked = validate(body);
  if (checked.error) return response(400, { error: checked.error });
  const list = designs(db);
  const isAdmin = user.role === 'ADMIN';
  const owned = list.filter((design) => (isAdmin ? design.ownerRole === 'ADMIN' : design.ownerId === user.id));
  if (owned.length >= (isAdmin ? MAX_ADMIN_DESIGNS : MAX_USER_DESIGNS)) {
    return response(409, { error: `You can keep up to ${isAdmin ? MAX_ADMIN_DESIGNS : MAX_USER_DESIGNS} saved designs. Delete one to save another.` });
  }
  const timestamp = now();
  const design = {
    id: id('dsg'),
    ...checked.value,
    ownerId: user.id,
    ownerRole: isAdmin ? 'ADMIN' : 'USER',
    visibility: isAdmin ? 'public' : 'private',
    createdAt: timestamp,
    updatedAt: timestamp
  };
  list.push(design);
  return response(201, { design: forResponse(design, user) });
}

function updateDesign(db, user, designId, body) {
  if (!user || user.role !== 'ADMIN') return response(404, { error: 'Design not found.' });
  const list = designs(db);
  const design = list.find((item) => item.id === designId && item.ownerRole === 'ADMIN');
  if (!design) return response(404, { error: 'Design not found.' });
  const checked = validate(body);
  if (checked.error) return response(400, { error: checked.error });
  Object.assign(design, checked.value, { updatedAt: now() });
  return response(200, { design: forResponse(design, user) });
}

function deleteDesign(db, user, designId) {
  const list = designs(db);
  const index = list.findIndex((design) => design.id === designId);
  const design = list[index];
  const allowed = design && (design.ownerId === user.id || (user.role === 'ADMIN' && design.ownerRole === 'ADMIN'));
  if (!allowed) return response(404, { error: 'Design not found.' });
  list.splice(index, 1);
  return response(200, { deleted: designId });
}

module.exports = { listDesigns, createDesign, updateDesign, deleteDesign };
