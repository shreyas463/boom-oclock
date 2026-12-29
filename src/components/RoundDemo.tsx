const TILES = [
  [0, 1, 0, 2, 0],
  [1, 3, 1, 0, 2],
  [0, 1, 4, 1, 0],
  [2, 0, 1, 3, 2],
  [0, 2, 0, 1, 0],
];

export function RoundDemo() {
  return (
    <div className="round-demo" aria-hidden="true">
      <div className="demo-card">
        <span className="demo-label">You tap</span>
        <div className="demo-grid">
          {TILES.flat().map((tone, i) => (
            <span key={i} className={`demo-tile tone-${tone} ${i === 12 ? "picked" : ""}`}>
              {i === 12 ? "2" : ""}
            </span>
          ))}
        </div>
      </div>
      <div className="demo-card">
        <span className="demo-label">Clock hits zero</span>
        <div className="demo-grid blast">
          {TILES.flat().map((tone, i) => (
            <span key={i} className={`demo-tile tone-${i === 12 || i === 7 || i === 11 || i === 13 || i === 17 ? 4 : tone} ${i === 12 ? "boom" : ""}`} />
          ))}
        </div>
      </div>
    </div>
  );
}
