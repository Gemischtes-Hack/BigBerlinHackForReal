import { useEffect, useState } from 'react';
import {
  GEAR_CATEGORIES,
  QUESTIONS,
  QUESTION_GROUPS,
  answeredCount,
  gearWeightG,
  type GearCategory,
  type MyGearItem,
  type Profile,
  type Question,
} from '@wander/supplies';
import { SuppliesError, loadProfile, saveGear, saveProfile } from './client.ts';
import { SAMPLE_TRIP } from './sample.ts';
import { CATEGORY_LABEL, TripSupplies } from './TripSupplies.tsx';
import { ContactCard } from '../share/ContactCard.tsx';
import './supplies.css';

const num = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });

type Load = { state: 'loading' } | { state: 'error'; error: SuppliesError } | { state: 'ready' };

function Field({ q, value, onChange }: { q: Question; value: Profile[keyof Profile]; onChange: (v: string | number | undefined) => void }) {
  const id = `profil-${q.id}`;
  if (q.kind === 'choice') {
    return (
      <fieldset className="pro-field pro-choice">
        <legend>{q.label}</legend>
        <div className="pro-options">
          {q.options.map((o) => (
            <label key={o.value} data-checked={value === o.value}>
              <input type="radio" name={id} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
              <span className="pro-option-label">{o.label}</span>
              {o.hint && <span className="pro-option-hint">{o.hint}</span>}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  if (q.kind === 'number') {
    return (
      <div className="pro-field">
        <label htmlFor={id}>{q.label}</label>
        <div className="pro-unit">
          <input
            id={id}
            type="number"
            inputMode="decimal"
            min={q.min}
            max={q.max}
            value={typeof value === 'number' ? value : ''}
            onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
          />
          <span aria-hidden="true">{q.unit}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="pro-field">
      <label htmlFor={id}>{q.label}</label>
      <input id={id} type="text" placeholder={q.placeholder} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value || undefined)} />
    </div>
  );
}

function ProfileForm({ initial }: { initial: Profile }) {
  const [profile, setProfile] = useState<Profile>(initial);
  const [status, setStatus] = useState<{ kind: 'idle' | 'saving' | 'saved' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const set = (id: keyof Profile, v: string | number | undefined) => {
    setStatus({ kind: 'idle' });
    setProfile((p) => {
      const next = { ...p } as Record<string, unknown>;
      if (v === undefined) delete next[id];
      else next[id] = v;
      return next as Profile;
    });
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setStatus({ kind: 'saving' });
    try {
      const doc = await saveProfile(profile);
      setProfile(doc.profile);
      setStatus({ kind: 'saved' });
    } catch (error) {
      setStatus({ kind: 'error', message: (error as Error).message });
    }
  };
  const outOfRange = QUESTIONS.filter((q) => q.kind === 'number' && typeof profile[q.id] === 'number' && ((profile[q.id] as number) < q.min || (profile[q.id] as number) > q.max));
  return (
    <form className="pro-form" onSubmit={submit} noValidate>
      {QUESTION_GROUPS.map((group) => (
        <div key={group} className="pro-group">
          <h3>{group}</h3>
          <div className="pro-grid">
            {QUESTIONS.filter((q) => q.group === group).map((q) => (
              <Field key={q.id} q={q} value={profile[q.id]} onChange={(v) => set(q.id, v)} />
            ))}
          </div>
        </div>
      ))}
      <div className="pro-save">
        <span className="sup-muted" aria-live="polite">
          {status.kind === 'saved'
            ? 'Saved.'
            : status.kind === 'error'
              ? status.message
              : outOfRange.length
                ? `Please check: ${outOfRange.map((q) => q.label).join(', ')} (not saved otherwise).`
                : `${answeredCount(profile)} of ${QUESTIONS.length} questions answered`}
        </span>
        <button type="submit" className="sup-button" disabled={status.kind === 'saving'}>
          {status.kind === 'saving' ? 'Saving …' : 'Save profile'}
        </button>
      </div>
    </form>
  );
}

type Draft = { name: string; category: GearCategory; weight: string; note: string };
const emptyDraft: Draft = { name: '', category: 'Kleidung', weight: '', note: '' };
const toDraft = (i: MyGearItem): Draft => ({ name: i.name, category: i.category, weight: i.weightG ? String(i.weightG) : '', note: i.note ?? '' });
const fromDraft = (d: Draft, id: string): MyGearItem => {
  const w = Number(d.weight.replace(',', '.'));
  return { id, name: d.name.trim(), category: d.category, ...(d.weight && w > 0 ? { weightG: Math.round(w) } : {}), ...(d.note.trim() ? { note: d.note.trim() } : {}) };
};

function GearForm({ draft, setDraft, onSubmit, onCancel, submitLabel, idPrefix }: { draft: Draft; setDraft: (d: Draft) => void; onSubmit: () => void; onCancel?: () => void; submitLabel: string; idPrefix: string }) {
  return (
    <form
      className="gear-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (draft.name.trim()) onSubmit();
      }}
    >
      <div className="pro-field gear-form-name">
        <label htmlFor={`${idPrefix}-name`}>Item</label>
        <input id={`${idPrefix}-name`} type="text" placeholder="e.g. Rab Microlight down jacket" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required />
      </div>
      <div className="pro-field">
        <label htmlFor={`${idPrefix}-cat`}>Category</label>
        <select id={`${idPrefix}-cat`} value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value as GearCategory })}>
          {GEAR_CATEGORIES.map((c) => (
            <option key={c} value={c}>{CATEGORY_LABEL[c] ?? c}</option>
          ))}
        </select>
      </div>
      <div className="pro-field">
        <label htmlFor={`${idPrefix}-weight`}>Weight</label>
        <div className="pro-unit">
          <input id={`${idPrefix}-weight`} type="number" inputMode="numeric" min={1} placeholder="e.g. 350" value={draft.weight} onChange={(e) => setDraft({ ...draft, weight: e.target.value })} />
          <span aria-hidden="true">g</span>
        </div>
      </div>
      <div className="pro-field gear-form-note">
        <label htmlFor={`${idPrefix}-note`}>Note</label>
        <input id={`${idPrefix}-note`} type="text" placeholder="optional, e.g. size M" value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
      </div>
      <div className="gear-form-actions">
        {onCancel && (
          <button type="button" className="sup-button sup-button-quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="sup-button" disabled={!draft.name.trim()}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

function GearList({ initial }: { initial: MyGearItem[] }) {
  const [items, setItems] = useState<MyGearItem[]>(initial);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [editing, setEditing] = useState<{ id: string; draft: Draft } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const persist = async (next: MyGearItem[]) => {
    const before = items;
    setItems(next);
    setSaving(true);
    setError(null);
    try {
      setItems(await saveGear(next));
      return true;
    } catch (e) {
      setItems(before);
      setError((e as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  };
  const total = gearWeightG(items);
  const byCategory = GEAR_CATEGORIES.map((c) => ({ category: c, list: items.filter((i) => i.category === c) })).filter((g) => g.list.length);

  return (
    <div className="sup-stack">
      <div className="sup-stats">
        <div>
          <strong>{items.length}</strong>
          <span>{items.length === 1 ? 'item' : 'items'}</span>
        </div>
        <div>
          <strong>{num.format(total / 1000)} kg</strong>
          <span>total weight{items.some((i) => !i.weightG) ? ' (excl. items without weight)' : ''}</span>
        </div>
      </div>

      {byCategory.length === 0 ? (
        <p className="sup-empty">Nothing added yet. Whatever you add here, Wander ticks off as owned on every tour.</p>
      ) : (
        <div className="gear-groups">
          {byCategory.map(({ category, list }) => (
            <section key={category} className="gear-group" aria-label={CATEGORY_LABEL[category] ?? category}>
              <h3>
                {CATEGORY_LABEL[category] ?? category}
                <span className="sup-muted"> · {num.format(gearWeightG(list) / 1000)} kg</span>
              </h3>
              <ul>
                {list.map((item) =>
                  editing?.id === item.id ? (
                    <li key={item.id} className="gear-item gear-item-editing">
                      <GearForm
                        idPrefix={`edit-${item.id}`}
                        draft={editing.draft}
                        setDraft={(d) => setEditing({ id: item.id, draft: d })}
                        submitLabel="Apply"
                        onCancel={() => setEditing(null)}
                        onSubmit={async () => {
                          if (await persist(items.map((i) => (i.id === item.id ? fromDraft(editing.draft, item.id) : i)))) setEditing(null);
                        }}
                      />
                    </li>
                  ) : (
                    <li key={item.id} className="gear-item">
                      <span className="gear-item-main">
                        <span className="sup-gear-name">{item.name}</span>
                        {item.note && <span className="sup-muted">{item.note}</span>}
                      </span>
                      <span className="gear-item-weight">{item.weightG ? `${num.format(item.weightG)} g` : '–'}</span>
                      <span className="gear-item-actions">
                        <button type="button" className="sup-icon-button" onClick={() => setEditing({ id: item.id, draft: toDraft(item) })} aria-label={`Edit ${item.name}`}>
                          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" />
                          </svg>
                        </button>
                        <button type="button" className="sup-icon-button" disabled={saving} onClick={() => void persist(items.filter((i) => i.id !== item.id))} aria-label={`Delete ${item.name}`}>
                          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" />
                          </svg>
                        </button>
                      </span>
                    </li>
                  ),
                )}
              </ul>
            </section>
          ))}
        </div>
      )}

      <div className="gear-add">
        <h3 className="sup-h4">Add item</h3>
        <GearForm
          idPrefix="add"
          draft={draft}
          setDraft={setDraft}
          submitLabel={saving ? 'Saving …' : 'Add'}
          onSubmit={async () => {
            if (await persist([...items, fromDraft(draft, `neu-${Date.now().toString(36)}`)])) setDraft({ ...emptyDraft, category: draft.category });
          }}
        />
      </div>
      {error && (
        <p className="sup-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** `#profil`: questionnaire, "Mein Gear" and a Probelauf of TripSupplies with a sample trip. */
export function ProfilePage() {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [doc, setDoc] = useState<{ profile: Profile; gear: MyGearItem[] }>({ profile: {}, gear: [] });
  const fetchDoc = () => {
    setLoad({ state: 'loading' });
    loadProfile().then(
      (d) => {
        setDoc({ profile: d.profile, gear: d.gear });
        setLoad({ state: 'ready' });
      },
      (error: unknown) => setLoad({ state: 'error', error: error instanceof SuppliesError ? error : new SuppliesError('failed', 'Could not load profile.') }),
    );
  };
  useEffect(fetchDoc, []);

  return (
    <main className="pro-page">
      <header className="pro-hero">
        <h1>Profile &amp; gear</h1>
        <p>Your details make gear and food suggestions personal. They stay in your account.</p>
        <nav className="pro-jump" aria-label="Sections">
          <a href="#profil" onClick={(e) => (e.preventDefault(), document.getElementById('pro-profil')?.scrollIntoView({ behavior: 'smooth' }))}>
            Profile
          </a>
          <a href="#profil" onClick={(e) => (e.preventDefault(), document.getElementById('pro-gear')?.scrollIntoView({ behavior: 'smooth' }))}>
            My gear
          </a>
          <a href="#profil" onClick={(e) => (e.preventDefault(), document.getElementById('pro-kontakt')?.scrollIntoView({ behavior: 'smooth' }))}>
            Emergency contact
          </a>
          <a href="#profil" onClick={(e) => (e.preventDefault(), document.getElementById('pro-probe')?.scrollIntoView({ behavior: 'smooth' }))}>
            Trial run
          </a>
        </nav>
      </header>

      {load.state === 'loading' && (
        <div className="sup-progress" role="status">
          <div className="sup-progress-head">
            <span className="sup-spinner" aria-hidden="true" />
            <span>Loading profile …</span>
          </div>
        </div>
      )}
      {load.state === 'error' && (
        <div className="sup-error" role="alert">
          <p>{load.error.message}</p>
          {load.error.code === 'unauthenticated' ? (
            <a className="sup-button sup-button-quiet" href="/api/auth/login">
              Sign in
            </a>
          ) : (
            <button type="button" className="sup-button sup-button-quiet" onClick={fetchDoc}>
              Try again
            </button>
          )}
        </div>
      )}
      {load.state === 'ready' && (
        <>
          <section className="pro-card" id="pro-profil" aria-labelledby="pro-profil-h">
            <div className="pro-card-head">
              <h2 id="pro-profil-h">Profile</h2>
              <p className="sup-muted">All fields are optional. Energy needs require weight and height.</p>
            </div>
            <ProfileForm initial={doc.profile} />
          </section>

          <section className="pro-card" id="pro-gear" aria-labelledby="pro-gear-h">
            <div className="pro-card-head">
              <h2 id="pro-gear-h">My gear</h2>
              <p className="sup-muted">What you already own. Changes save right away.</p>
            </div>
            <GearList initial={doc.gear} />
          </section>

          <section className="pro-card" id="pro-kontakt" aria-labelledby="pro-kontakt-h">
            <div className="pro-card-head">
              <h2 id="pro-kontakt-h">Emergency contact</h2>
              <p className="sup-muted">Gets your tour plan and arrival by SMS when you share. Optional, and only with their consent.</p>
            </div>
            <ContactCard />
          </section>

          <section className="pro-card" id="pro-probe" aria-labelledby="pro-probe-h">
            <div className="pro-card-head">
              <h2 id="pro-probe-h">Trial run</h2>
              <p className="sup-muted">A sample tour to try it out. Later this appears with every planned tour.</p>
            </div>
            <TripSupplies trip={SAMPLE_TRIP} />
          </section>
        </>
      )}
    </main>
  );
}
