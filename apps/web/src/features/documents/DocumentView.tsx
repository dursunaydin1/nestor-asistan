// The printable page of a document, drawn from its stored content
import type { DocumentContent } from './templates.ts';
import { formatDate, formatDateTime } from '../../i18n/index.ts';

export function DocumentView({
  content,
  signature,
  signedAt,
}: {
  content: DocumentContent;
  signature: string | null;
  signedAt: string | null;
}) {
  const office = content.office;
  return (
    <article className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-sm leading-relaxed text-slate-900 print:rounded-none print:border-0 print:p-0">
      <header className="space-y-0.5 border-b border-slate-200 pb-3">
        <p className="text-base font-bold">{office.legalName || office.name}</p>
        {office.licenseNo && <p>Yetki belgesi no: {office.licenseNo}</p>}
        {office.address && <p>{office.address}</p>}
        {office.phone && <p>{office.phone}</p>}
      </header>

      <h2 className="text-center text-lg font-bold">{content.title}</h2>
      <p className="text-right">Tarih: {formatDate(content.date)}</p>

      <section>
        <h3 className="font-semibold">{content.partyRole}</h3>
        <p>Adı soyadı: {content.party.name}</p>
        {content.party.idNo && <p>T.C. kimlik no: {content.party.idNo}</p>}
        {content.party.phone && <p>Telefon: {content.party.phone}</p>}
      </section>

      <section>
        <h3 className="font-semibold">Taşınmaz{content.properties.length > 1 ? 'lar' : ''}</h3>
        <ol className="list-decimal space-y-1 pl-5">
          {content.properties.map((property) => (
            <li key={property.id}>
              {property.summary}
              {property.region && ` · ${property.region}`}
              {property.address && ` · ${property.address}`}
              {property.registry && ` · ${property.registry}`}
              {property.price && ` · ${property.price}`}
            </li>
          ))}
        </ol>
      </section>

      <ol className="list-decimal space-y-2 pl-5">
        {content.clauses.map((clause) => (
          <li key={clause}>{clause}</li>
        ))}
      </ol>

      <section className="grid grid-cols-2 gap-6 pt-4">
        <div className="space-y-1">
          <p className="font-semibold">{content.partyRole}</p>
          <p>{content.party.name}</p>
          {signature ? (
            <img src={signature} alt="İmza" className="h-20 w-auto" />
          ) : (
            <div className="h-20 border-b border-slate-400" />
          )}
          {signedAt && <p className="text-xs text-slate-600">{formatDateTime(signedAt)}</p>}
        </div>
        <div className="space-y-1">
          <p className="font-semibold">Danışman</p>
          <p>{content.agent}</p>
          <p className="text-xs text-slate-600">{office.legalName || office.name}</p>
        </div>
      </section>
    </article>
  );
}
