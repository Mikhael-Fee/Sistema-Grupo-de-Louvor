import { useEffect, useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, FileText, Flame, Music2, Printer } from 'lucide-react';
import ChordSheet from '../components/ChordSheet';
import { EmptyState } from '../components/ui';
import { useMinistry } from '../context/MinistryContext';
import { cleanChordSheet } from '../lib/cifraclub';
import { transposeContent } from '../lib/music';
import { isPendingChords } from '../lib/suggestions';
import { applyTheme } from '../lib/theme';
import './songs.css';
import './service-print.css';

const longDate = (date: string) =>
  new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  );

/**
 * The service repertoire as one printable document: every chord sheet in the key saved for the service,
 * with the Candeia logo on top and a watermark on each page. "Salvar como PDF" in the print dialog makes the file.
 */
export default function ServicePrintPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const { data } = useMinistry();
  const service = data.services.find(item => item.id === id);
  const showChords = params.get('letra') !== '1';

  // Paper is always light, whatever theme the person uses in the app.
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'light');
    return () => applyTheme();
  }, []);

  const items = useMemo(
    () =>
      (service?.repertoire || []).map(item => {
        const song = data.songs.find(candidate => candidate.id === item.songId);
        const pending = song ? isPendingChords(song) : false;
        return {
          item,
          song,
          pending,
          content: song && !pending ? transposeContent(cleanChordSheet(song.content), song.originalKey, item.key) : '',
        };
      }),
    [service, data.songs],
  );

  useEffect(() => {
    if (!service) return;
    const previous = document.title;
    // The title becomes the PDF's file name in most browsers.
    document.title = `Repertório ${service.type} ${service.date}`;
    return () => {
      document.title = previous;
    };
  }, [service?.id, service?.type, service?.date]);

  if (!service)
    return (
      <main className="print-screen">
        <div className="card print-missing">
          <EmptyState
            title="Culto não encontrado"
            description="Ele pode ter sido removido."
            action={
              <Link className="button button-primary" to="/cultos">
                Ver cultos
              </Link>
            }
          />
        </div>
      </main>
    );

  return (
    <main className="print-screen">
      <div className="print-toolbar" role="toolbar" aria-label="Opções do PDF">
        <Link className="button button-secondary" to={`/cultos/${service.id}`}>
          <ArrowLeft size={16} />
          <span>Voltar ao culto</span>
        </Link>
        <div className="song-content-tabs" role="group" aria-label="Conteúdo do PDF">
          <button className={showChords ? 'active' : ''} aria-pressed={showChords} onClick={() => setParams({}, { replace: true })}>
            <Music2 size={16} />
            <span>Letra e cifra</span>
          </button>
          <button
            className={!showChords ? 'active' : ''}
            aria-pressed={!showChords}
            onClick={() => setParams({ letra: '1' }, { replace: true })}
          >
            <FileText size={16} />
            <span>Somente letra</span>
          </button>
        </div>
        <button className="button button-primary print-action" onClick={() => window.print()}>
          <Printer size={16} />
          Imprimir ou salvar PDF
        </button>
        <p className="print-hint">Na janela de impressão, escolha “Salvar como PDF” para ter o arquivo.</p>
      </div>

      <div className="print-watermark" aria-hidden="true">
        <Flame size={150} strokeWidth={1.2} />
        <span>Candeia</span>
      </div>

      <article className="print-doc" aria-label={`Repertório de ${service.type}`}>
        <header className="print-cover">
          <div className="print-brand">
            <span className="print-brand-mark">
              <Flame size={26} strokeWidth={1.8} aria-hidden="true" />
            </span>
            <span>
              <strong>Candeia</strong>
              <small>MINISTÉRIO DE LOUVOR</small>
            </span>
          </div>
          <p className="print-eyebrow">REPERTÓRIO</p>
          <h1>{service.type}</h1>
          <p className="print-when">
            {longDate(service.date)}
            {service.time && ` · ${service.time}`}
          </p>
          <ol className="print-index">
            {items.map(({ item, song }, index) => (
              <li key={item.id}>
                <span className="print-index-number">{String(index + 1).padStart(2, '0')}</span>
                <span className="print-index-title">
                  <strong>{song?.title || 'Música indisponível'}</strong>
                  {song?.artist && <small>{song.artist}</small>}
                </span>
                <span className="print-key">Tom {item.key}</span>
              </li>
            ))}
          </ol>
        </header>

        {items.map(({ item, song, pending, content }, index) => (
          <section className="print-song" key={item.id} aria-label={song?.title || 'Música indisponível'}>
            <header className="print-song-heading">
              <span className="print-song-number">{String(index + 1).padStart(2, '0')}</span>
              <div>
                <h2>{song?.title || 'Música indisponível'}</h2>
                {song?.artist && <p>{song.artist}</p>}
              </div>
              <span className="print-song-side">
                <span className="print-song-brand" aria-hidden="true">
                  <Flame size={12} /> Candeia
                </span>
                <span className="print-key">Tom {item.key}</span>
              </span>
            </header>
            {item.notes && <p className="print-song-note">{item.notes}</p>}
            {pending || !song ? (
              <p className="print-song-pending">
                {song
                  ? 'Cifra pendente: esta música ainda não tem letra e acordes na biblioteca.'
                  : 'Esta música não está mais na biblioteca.'}
              </p>
            ) : (
              <div className={`song-sheet print-sheet ${showChords ? 'song-sheet-chords' : ''}`}>
                <ChordSheet content={content} showChords={showChords} />
              </div>
            )}
          </section>
        ))}
        <footer className="print-footer">
          <Flame size={13} aria-hidden="true" /> Candeia · Ministério de louvor
        </footer>
      </article>
    </main>
  );
}
