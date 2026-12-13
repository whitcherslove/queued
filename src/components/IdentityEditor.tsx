import { useState } from 'react';
import { type Profile, saveIdentity } from '../lib/profile';
import Avatar from './Avatar';

/** Your name and @handle — how friends see you. Used on the profile page and (folded) on Friends. */
export default function IdentityEditor({ profile, onProfile, showAvatar = true, onSaved }: { profile: Profile; onProfile: (p: Profile) => void; showAvatar?: boolean; onSaved?: () => void }) {
  const [name, setName] = useState(profile.display_name ?? '');
  const [handle, setHandle] = useState(profile.handle ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const changed = name !== (profile.display_name ?? '') || handle.replace(/^@/, '').toLowerCase() !== (profile.handle ?? '');
  const save = async () => {
    setErr(''); setBusy(true);
    try {
      await saveIdentity(profile.id, name, handle);
      onProfile({ ...profile, display_name: name.trim() || null, handle: handle.trim().replace(/^@/, '').toLowerCase() || null });
      onSaved?.();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  return (
    <div className="stack-sm">
      <div className="row nowrap">
        {showAvatar && <Avatar url={profile.avatar_url} email={profile.email} size={44} />}
        <div className="stack-sm grow">
          <input className="text-input" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Your name" />
          <input className="text-input" placeholder="@handle" value={handle} onChange={(e) => setHandle(e.target.value)} aria-label="Your @handle" autoCapitalize="none" />
        </div>
      </div>
      {err && <span className="error small">{err}</span>}
      {changed && <button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>}
    </div>
  );
}
