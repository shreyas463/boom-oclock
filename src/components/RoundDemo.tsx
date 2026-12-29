function Grid({ cells }: { cells: Array<string | null> }) {
  return (
    <div className="demo-grid">
      {cells.map((cell, i) => (
        <span key={i} className={`demo-tile ${cell ? "tone-1" : ""} ${cell?.includes("!") ? "ready" : ""}`}>
          {cell ? cell.replace("!", "") : ""}
        </span>
      ))}
    </div>
  );
}

const TAP = [
  "1", null, null,
  null, null, null,
  null, null, null,
];

const READY = [
  "2!", null, null,
  null, null, null,
  null, null, null,
];

const BOOM = [
  null, "1", null,
  "1", null, null,
  null, null, null,
];

export function RoundDemo() {
  return (
    <div className="round-demo" aria-hidden="true">
      <figure>
        <Grid cells={TAP} />
        <figcaption>Tap. The number goes up.</figcaption>
      </figure>
      <figure>
        <Grid cells={READY} />
        <figcaption>A corner tile is ready at 2.</figcaption>
      </figure>
      <figure>
        <Grid cells={BOOM} />
        <figcaption>It explodes and takes the tiles beside it.</figcaption>
      </figure>
    </div>
  );
}
