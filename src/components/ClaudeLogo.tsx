// A simplified version of the Claude spark mark (a burst of rounded rays) in Claude's orange.
// Swap in the official asset from Anthropic's brand resources if you have it.
const RAYS = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]

export function ClaudeLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <g stroke="#D97757" strokeWidth={2.4} strokeLinecap="round" transform="translate(12 12)">
        {RAYS.map((deg, i) => (
          <line key={deg} x1={0} y1={-3.2} x2={0} y2={i % 2 === 0 ? -10 : -8} transform={`rotate(${deg})`} />
        ))}
      </g>
    </svg>
  )
}
