import { shelfCloudConfig } from './shelf-cloud-config.js?v=cloud-shelf-1';

const CAKES = 'day_by_slice_cakes';
const LABELS = 'day_by_slice_labels';
const SLICE_NOTE_PREFIX = 'day-by-slice:slice-note:v1:';

function loadSupabase() {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.98.0';
    const timeout = setTimeout(() => {
      script.remove();
      reject(new Error('Supabase SDK request timed out'));
    }, 8000);
    script.onload = () => {
      clearTimeout(timeout);
      resolve(window.supabase.createClient);
    };
    script.onerror = () => {
      clearTimeout(timeout);
      reject(new Error('Supabase SDK unavailable'));
    };
    document.head.appendChild(script);
  });
}

async function checked(request) {
  const { data, error } = await request;
  if (error?.code === '23505') throw new DOMException('This tray is occupied', 'ConstraintError');
  if (error) throw error;
  return data;
}

function createCloudStorage(client, userId) {
  // Scope every operation to the account that opened this scene. RLS
  // also enforces ownership in the database if a session changes.
  const owned = table => client.from(table).select().eq('user_id', userId);
  return {
    async read() {
      const rows = await checked(owned(CAKES).order('cake_id'));
      return rows.map(row => ({
        id: row.cake_id, slotId: row.slot_id, presentation: row.presentation,
        notes: row.notes, deleted: row.deleted,
      }));
    },
    async readLabels() {
      const rows = await checked(owned(LABELS));
      return Object.fromEntries(rows.map(row => [row.slot_id, row.note]));
    },
    async save(entry) {
      const model = {
        user_id: userId, cake_id: entry.id, slot_id: entry.slotId,
        presentation: entry.presentation ?? null, notes: entry.notes ?? {}, deleted: !!entry.deleted,
      };
      if (entry.deleted) {
        await checked(client.from(CAKES).upsert(model, { onConflict: 'user_id,cake_id' }));
        return;
      }
      const inserted = await checked(client.from(CAKES).upsert(model, {
        onConflict: 'user_id,cake_id', ignoreDuplicates: true,
      }).select('cake_id'));
      if (inserted.length) return;
      const moved = await checked(client.from(CAKES).update({ slot_id: entry.slotId })
        .eq('user_id', userId).eq('cake_id', entry.id).eq('deleted', false).select('cake_id'));
      if (!moved.length) throw new Error('Cake was removed from the shared shelf');
    },
    async remove(id) {
      const moved = await checked(client.from(CAKES).update({ slot_id: null })
        .eq('user_id', userId).eq('cake_id', id).eq('deleted', false).select('cake_id'));
      if (!moved.length) throw new Error('Cake was removed from the shared shelf');
    },
    async saveSliceNote(cakeId, key, text, exampleSlot) {
      const saved = await checked(client.rpc('save_day_by_slice_note', {
        cake_key: cakeId, slice_key: key, note_text: text, example_slot: exampleSlot ?? null,
      }));
      if (!saved) throw new Error('Cake was removed from the shared shelf');
    },
    saveLabel: (slotId, note) => checked(client.from(LABELS).upsert({
      user_id: userId, slot_id: slotId, note,
    }, { onConflict: 'user_id,slot_id' })),
  };
}

export function sliceNoteKey(slice) {
  const { sliceId, index } = slice.userData.shelfSlice;
  return sliceId ?? 'sector:' + index;
}

export function localSliceNoteKey(cake, slice) {
  const { sliceId } = slice.userData.shelfSlice;
  return sliceId ? SLICE_NOTE_PREFIX + sliceId : 'day-by-slice:shelf-note:v1:' + cake.storageId + ':' + sliceNoteKey(slice);
}

export function collectSliceNotes(cake) {
  const notes = Object.create(null);
  cake.group.traverse(part => {
    if (!part.userData.shelfSlice) return;
    try {
      const note = localStorage.getItem(localSliceNoteKey(cake, part));
      if (note) notes[sliceNoteKey(part)] = note;
    } catch {}
  });
  return notes;
}

export async function openCloudShelf() {
  const { url, publishableKey } = shelfCloudConfig;
  if (!url || !publishableKey) return null;
  if (!publishableKey.startsWith('sb_publishable_')) throw new Error('Expected a Supabase publishable key');
  const createClient = await loadSupabase();
  const client = createClient(url, publishableKey, {
    auth: { storageKey: 'day-by-slice:cloud-shelf', detectSessionInUrl: false },
    global: { fetch: (input, options) => {
      const timeout = AbortSignal.timeout(10000);
      const signal = options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
      return fetch(input, { ...options, signal });
    } },
  });
  const session = (await checked(client.auth.getSession())).session;
  const userId = session?.user.id;

  const toggle = document.querySelector('#cloud-shelf-toggle');
  const dialog = document.querySelector('#cloud-shelf-dialog');
  const form = dialog.querySelector('form');
  const account = dialog.querySelector('.cloud-shelf-account');
  const signOut = dialog.querySelector('[data-sign-out]');
  const message = dialog.querySelector('[role="status"]');
  form.hidden = !!session;
  signOut.hidden = !session;
  if (session) {
    account.textContent = session.user.email;
    toggle.textContent = '云端展示架';
  }
  toggle.hidden = false;
  toggle.onclick = () => dialog.showModal();
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  form.onsubmit = async event => {
    event.preventDefault();
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true;
    message.textContent = '正在登录…';
    try {
      const fields = new FormData(form);
      await checked(client.auth.signInWithPassword({ email: fields.get('email').trim(), password: fields.get('password') }));
      form.reset();
      location.reload();
    } catch {
      message.textContent = '登录失败，请检查邮箱、密码和网络后重试。';
      submit.disabled = false;
    }
  };
  signOut.onclick = async () => {
    signOut.disabled = true;
    try {
      // Keep the exhibition computer signed in when the viewer logs out.
      await checked(client.auth.signOut({ scope: 'local' }));
      location.reload();
    } catch {
      message.textContent = '退出失败，请再试一次。';
      signOut.disabled = false;
    }
  };
  if (!userId) return null;
  client.auth.onAuthStateChange((_event, changedSession) => {
    if (changedSession?.user.id !== userId) location.reload();
  });
  return createCloudStorage(client, userId);
}
