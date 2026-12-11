const TONES = 5;

/** A round first letter that gives each store or person its own color. */
export function Badge({ name }: { name: string }) {
  const tone = [...name].reduce((sum, letter) => sum + letter.codePointAt(0)!, 0) % TONES;
  return (
    <span className={`badge tone-${tone}`} aria-hidden="true">
      {[...name.trim()][0]?.toUpperCase()}
    </span>
  );
}
