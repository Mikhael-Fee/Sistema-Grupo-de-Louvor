import { chordSegments, stripChords } from '../lib/music';
import { sectionLabel } from '../lib/song-sections';

/** A chord sheet already in the key to show: chords over the lyrics, or only the lyrics. */
export default function ChordSheet({ content, showChords }: { content: string; showChords: boolean }) {
  if (!showChords)
    return (
      <div className="song-lyrics-only">
        {stripChords(content)
          .split('\n')
          .map((line, lineIndex) => {
            const section = sectionLabel(line);
            return section ? (
              <span className="song-section-line" key={lineIndex}>
                <span className="song-section-label">{section.label}</span>
                {section.rest && ` ${section.rest}`}
                {'\n'}
              </span>
            ) : (
              <span key={lineIndex}>
                {line}
                {'\n'}
              </span>
            );
          })}
      </div>
    );
  return (
    <>
      {content.split('\n').map((line, lineIndex) => {
        const section = sectionLabel(line);
        const rest = section ? section.rest : line;
        const chords = rest.length
          ? chordSegments(rest)
              .filter(segment => segment.chord || segment.text)
              .map((segment, index) => (
                <span className={`song-segment${segment.chord && !segment.text.trim() ? ' song-segment-instrumental' : ''}`} key={index}>
                  <span className="song-chord">{segment.chord || ' '}</span>
                  <span className="song-lyric">{segment.text}</span>
                </span>
              ))
          : null;
        if (section)
          return (
            <div className="song-line song-section-line" key={lineIndex}>
              <span className="song-section-label">{section.label}</span>
              {chords}
            </div>
          );
        return (
          <div className="song-line" key={lineIndex}>
            {chords ?? <span className="song-blank-line">&nbsp;</span>}
          </div>
        );
      })}
    </>
  );
}
