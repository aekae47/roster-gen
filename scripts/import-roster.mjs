#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp } from 'firebase/app';
import { getFirestore, doc, getDoc, setDoc } from 'firebase/firestore';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const PASTEL_COLORS = [
  '#FFB3BA', '#FFDFBA', '#FFFFBA', '#BAFFC9', '#BAE1FF',
  '#E2F0CB', '#FFDAC1', '#E0BBE4', '#957DAD', '#D291BC',
  '#FEC8D8', '#FF9AA2', '#C7CEEA', '#B5EAD7', '#FF9CEE'
];

const firebaseConfig = {
  apiKey: "AIza" + "SyCwPvJoEU4P7hsTjMOnjFdjirlOXUg1FTA",
  authDomain: "dutyroster1-92765.firebaseapp.com",
  projectId: "dutyroster1-92765",
  storageBucket: "dutyroster1-92765.firebasestorage.app",
  messagingSenderId: "80624615508",
  appId: "1:80624615508:web:39e018bb5ef0debac82dc1",
};

function loadEnvFiles() {
  for (const filename of ['.env', '.env.local']) {
    const filePath = path.join(ROOT_DIR, filename);
    if (!fs.existsSync(filePath)) continue;
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
}

function normalizeName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/^dr\.?\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseArgs(argv) {
  const args = {
    apply: false,
    listDoctors: false,
    addMissing: false,
    file: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') args.apply = true;
    else if (a === '--dry-run') args.apply = false;
    else if (a === '--list-doctors') args.listDoctors = true;
    else if (a === '--add-missing') args.addMissing = true;
    else if (a === '--file' && argv[i + 1]) args.file = argv[++i];
    else if (!a.startsWith('-') && !args.file) args.file = a;
  }
  return args;
}

function loadAliases() {
  const aliasPath = path.join(__dirname, 'doctor-aliases.json');
  if (!fs.existsSync(aliasPath)) return {};
  const raw = JSON.parse(fs.readFileSync(aliasPath, 'utf8'));
  const normalized = {};
  for (const [k, v] of Object.entries(raw)) {
    normalized[normalizeName(k)] = normalizeName(v);
  }
  return normalized;
}

function findDoctor(doctors, rawName, aliases = {}) {
  const base = normalizeName(rawName);
  if (!base) return null;
  const target = aliases[base] || base;
  // Exact normalized match first
  const exact = doctors.find(d => normalizeName(d.name) === target);
  if (exact) return exact;
  // Fallback: single-token or substring match if unique
  const partial = doctors.filter(d => {
    const dn = normalizeName(d.name);
    return dn.includes(target) || target.includes(dn);
  });
  return partial.length === 1 ? partial[0] : null;
}

function extractEntryNames(entry) {
  const items = [];
  if (Array.isArray(entry.doctors)) {
    for (const d of entry.doctors) {
      if (typeof d === 'string' && d.trim()) items.push({ name: d.trim(), defaultCategory: 'faculty' });
      else if (d && d.name) items.push({ name: d.name.trim(), defaultCategory: d.category || 'faculty' });
    }
  }
  if (entry.ap_sr && String(entry.ap_sr).trim()) {
    items.push({ name: String(entry.ap_sr).trim(), defaultCategory: 'faculty' });
  }
  if (entry.faculty && String(entry.faculty).trim()) {
    items.push({ name: String(entry.faculty).trim(), defaultCategory: 'faculty' });
  }
  if (entry.pg && String(entry.pg).trim()) {
    items.push({ name: String(entry.pg).trim(), defaultCategory: 'senior_pg' });
  }
  if (entry.senior_pg && String(entry.senior_pg).trim()) {
    items.push({ name: String(entry.senior_pg).trim(), defaultCategory: 'senior_pg' });
  }
  if (entry.junior_pg && String(entry.junior_pg).trim()) {
    items.push({ name: String(entry.junior_pg).trim(), defaultCategory: 'junior_pg' });
  }
  return items;
}

async function getRosterStore(requireAuth) {
  const serviceAccountPath = process.env.GOOGLE_APPLICATION_CREDENTIALS
    ? path.resolve(process.cwd(), process.env.GOOGLE_APPLICATION_CREDENTIALS)
    : path.join(ROOT_DIR, 'serviceAccountKey.json');

  if (fs.existsSync(serviceAccountPath)) {
    const { initializeApp: initAdmin, cert } = await import('firebase-admin/app');
    const { getFirestore: getAdminFirestore } = await import('firebase-admin/firestore');
    const serviceAccount = JSON.parse(fs.readFileSync(serviceAccountPath, 'utf8'));
    initAdmin({ credential: cert(serviceAccount) });
    const adminDb = getAdminFirestore();
    const docRef = adminDb.doc('rosters/main_roster');
    const logRef = adminDb.doc('rosters/changelog');
    return {
      authMode: 'service-account',
      async read() {
        const snap = await docRef.get();
        return snap.exists ? snap.data() : null;
      },
      async write(payload) {
        await docRef.set(payload, { merge: true });
      },
      async appendChangelog(newEntries) {
        if (!newEntries.length) return;
        const snap = await logRef.get();
        const existing = snap.exists ? (snap.data().entries || []) : [];
        await logRef.set({ entries: [...newEntries, ...existing].slice(0, 500) }, { merge: true });
      },
    };
  }

  const app = initializeApp(firebaseConfig);
  const db = getFirestore(app);
  const auth = getAuth(app);
  const email = process.env.ROSTER_EMAIL;
  const password = process.env.ROSTER_PASSWORD;

  if (email && password) {
    await signInWithEmailAndPassword(auth, email, password);
  } else if (requireAuth) {
    console.error('Missing serviceAccountKey.json or ROSTER_EMAIL/ROSTER_PASSWORD in .env.local.');
    process.exit(1);
  }

  const rosterRef = doc(db, 'rosters', 'main_roster');
  const logRef = doc(db, 'rosters', 'changelog');
  return {
    authMode: email ? 'email-password' : 'anonymous-read',
    async read() {
      const snap = await getDoc(rosterRef);
      return snap.exists() ? snap.data() : null;
    },
    async write(payload) {
      await setDoc(rosterRef, payload, { merge: true });
    },
    async appendChangelog(newEntries) {
      if (!newEntries.length) return;
      const snap = await getDoc(logRef);
      const existing = snap.exists() ? (snap.data().entries || []) : [];
      await setDoc(logRef, { entries: [...newEntries, ...existing].slice(0, 500) }, { merge: true });
    },
  };
}

async function main() {
  loadEnvFiles();
  const args = parseArgs(process.argv.slice(2));

  if (!args.listDoctors && !args.file) {
    console.error('Usage:');
    console.error('  node scripts/import-roster.mjs --list-doctors');
    console.error('  node scripts/import-roster.mjs --file <roster.json> [--dry-run | --apply] [--add-missing]');
    process.exit(1);
  }

  const store = await getRosterStore(args.apply);
  const data = await store.read();
  if (!data) {
    console.error('Document rosters/main_roster does not exist.');
    process.exit(1);
  }
  const doctors = [...(data.doctors || [])];
  const assignments = { ...(data.assignments || {}) };
  const notes = { ...(data.notes || {}) };

  if (args.listDoctors) {
    console.log(`Found ${doctors.length} doctors in rosters/main_roster:`);
    for (const d of doctors) {
      console.log(`  - ${d.name} [${d.category}] (id: ${d.id})`);
    }
    process.exit(0);
  }

  const filePath = path.resolve(process.cwd(), args.file);
  const payload = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const entries = payload.entries || [];

  if (!Array.isArray(entries) || entries.length === 0) {
    console.error('Input JSON must have a non-empty "entries" array.');
    process.exit(1);
  }

  const aliases = loadAliases();
  const unmatched = new Map();
  const addedDoctors = [];
  let updatedDays = 0;

  for (const entry of entries) {
    const dateKey = entry.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      console.error(`Invalid date format "${dateKey}". Expected YYYY-MM-DD.`);
      process.exit(1);
    }

    const items = extractEntryNames(entry);
    const dayDocIds = [];

    for (const item of items) {
      let docObj = findDoctor(doctors, item.name, aliases);
      if (!docObj && args.addMissing) {
        docObj = {
          id: `${Date.now()}_${doctors.length}`,
          name: item.name,
          category: item.defaultCategory,
          color: PASTEL_COLORS[doctors.length % PASTEL_COLORS.length],
        };
        doctors.push(docObj);
        addedDoctors.push(docObj);
      } else if (!docObj) {
        unmatched.set(item.name, item.defaultCategory);
        continue;
      }
      if (!dayDocIds.includes(docObj.id)) {
        dayDocIds.push(docObj.id);
      }
    }

    assignments[dateKey] = dayDocIds;
    if (typeof entry.note === 'string') {
      if (entry.note.trim()) notes[dateKey] = entry.note.trim();
      else delete notes[dateKey];
    }
    updatedDays++;
  }

  console.log(`\nProcessed ${updatedDays} date(s) from ${args.file}.`);
  if (addedDoctors.length > 0) {
    console.log(`New doctors to add (${addedDoctors.length}):`);
    for (const d of addedDoctors) {
      console.log(`  + ${d.name} [${d.category}]`);
    }
  }
  if (unmatched.size > 0) {
    console.warn(`\nUnmatched doctor names (${unmatched.size}):`);
    for (const [name, cat] of unmatched.entries()) {
      console.warn(`  ? "${name}" (suggested category: ${cat})`);
    }
    console.warn('Re-run with --add-missing to create them automatically, or map them to existing names.');
    if (args.apply) {
      console.error('\nAborting --apply because unmatched doctors remain.');
      process.exit(1);
    }
  }

  if (!args.apply) {
    console.log('\n[DRY RUN] No changes written to Firestore. Re-run with --apply to save.');
    process.exit(0);
  }

  const nameById = {};
  for (const d of [...(data.doctors || []), ...doctors]) nameById[d.id] = d.name;
  const getName = (id) => nameById[id] || id;
  const timestamp = new Date().toISOString();
  const changelogEntries = [];
  let logIdx = 0;

  for (const entry of entries) {
    const dateKey = entry.date;
    const prevIds = (data.assignments || {})[dateKey] || [];
    const nextIds = assignments[dateKey] || [];
    const removed = prevIds.filter(id => !nextIds.includes(id));
    const added = nextIds.filter(id => !prevIds.includes(id));

    if (removed.length > 0 && added.length > 0) {
      changelogEntries.push({
        id: `${Date.now()}_${logIdx++}`,
        timestamp,
        by: 'cli-import',
        dateKey,
        type: 'replace',
        fromDocIds: removed,
        toDocIds: added,
        summary: `Replaced ${removed.map(getName).join(', ')} with ${added.map(getName).join(', ')}`,
        reason: `Imported from ${path.basename(args.file)}`,
      });
    } else if (added.length > 0) {
      changelogEntries.push({
        id: `${Date.now()}_${logIdx++}`,
        timestamp,
        by: 'cli-import',
        dateKey,
        type: 'add',
        fromDocIds: [],
        toDocIds: added,
        summary: `Added ${added.map(getName).join(', ')}`,
        reason: `Imported from ${path.basename(args.file)}`,
      });
    } else if (removed.length > 0) {
      changelogEntries.push({
        id: `${Date.now()}_${logIdx++}`,
        timestamp,
        by: 'cli-import',
        dateKey,
        type: 'remove',
        fromDocIds: removed,
        toDocIds: [],
        summary: `Removed ${removed.map(getName).join(', ')}`,
        reason: `Imported from ${path.basename(args.file)}`,
      });
    }
  }

  await store.write({
    doctors,
    assignments,
    notes,
    startDay: data.startDay ?? 26,
    lastUpdated: timestamp,
  });

  if (changelogEntries.length > 0) {
    await store.appendChangelog(changelogEntries);
    console.log(`Logged ${changelogEntries.length} change(s) to rosters/changelog.`);
  }

  console.log('\nSuccessfully saved roster updates to Firestore (rosters/main_roster)!');
  process.exit(0);
}

main().catch((err) => {
  console.error('Import failed:', err);
  process.exit(1);
});
