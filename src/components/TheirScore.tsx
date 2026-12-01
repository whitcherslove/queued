import ScoreRing from './ScoreRing';

/**
 * Someone else's score, as they rated it: the ring in THEIR scale, plus a small "/10" or "/5"
 * when it isn't yours. The ring's colour is the same in both scales (8/10 is green like 4/5).
 */
export default function TheirScore({ value, theirs, mine, size, fontSize }: { value: number | null; theirs: 5 | 10 | number | null | undefined; mine: 5 | 10; size: number; fontSize?: number }) {
  if (value === null || value === undefined) return null;
  const sc = (theirs === 10 ? 10 : 5) as 5 | 10;
  return (
    <span className="their-score">
      <ScoreRing value={Number(value)} scale={sc} size={size} fontSize={fontSize} label={'Score ' + value + ' out of ' + sc} />
      {sc !== mine && <span className="their-scale">/{sc}</span>}
    </span>
  );
}
