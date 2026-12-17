// Create menu → "Görüşme notu": pick the person, write the note
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { to } from '../../app/paths.ts';
import { db } from '../../data/db.ts';
import { t } from '../../i18n/index.ts';
import { PageTop } from '../shared/PageTop.tsx';
import { PersonPicker } from '../shared/PersonPicker.tsx';
import { ContactForm } from './PersonDetailPage.tsx';

export function ContactNotePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [personId, setPersonId] = useState(params.get('kisi'));
  const person = useLiveQuery(() => (personId ? db.persons.get(personId) : undefined), [personId]);
  return (
    <>
      <PageTop title={t('create.note')} subtitle={person?.name} />
      <div className="px-4">
        {personId ? (
          <ContactForm
            personId={personId}
            onDone={() => void navigate(to.person(personId), { replace: true })}
          />
        ) : (
          <PersonPicker onPick={setPersonId} />
        )}
      </div>
    </>
  );
}
