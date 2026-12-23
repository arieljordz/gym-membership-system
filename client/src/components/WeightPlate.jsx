/** Decorative gym plate behind the brand panel on the signed-out pages. */
export default function WeightPlate() {
  return (
    <svg className="auth-plate" viewBox="-300 -300 600 600" aria-hidden="true" focusable="false">
      <defs>
        <path id="plate-top" d="M-194 0A194 194 0 0 1 194 0" />
        <path id="plate-bottom" d="M-238 0A238 238 0 0 0 238 0" />
      </defs>
      <circle r="298" fill="#20262d" />
      <circle r="284" fill="none" stroke="#2e353d" strokeWidth="3" />
      <circle r="266" fill="none" stroke="var(--fz-brand)" strokeWidth="10" />
      <circle r="160" fill="#191e24" stroke="#2e353d" strokeWidth="3" />
      <g className="auth-plate-text">
        <text>
          <textPath href="#plate-top" startOffset="50%">
            FITZONE
          </textPath>
        </text>
        <text>
          <textPath href="#plate-bottom" startOffset="50%">
            20 KG
          </textPath>
        </text>
      </g>
      <g fill="var(--fz-ink)" stroke="#2e353d" strokeWidth="3">
        {[30, 150, 270].map((angle) => (
          <rect key={angle} x="88" y="-32" width="44" height="64" rx="22" transform={`rotate(${angle})`} />
        ))}
      </g>
      {/* Hub and the end of the bar */}
      <circle r="62" fill="#3a434d" />
      <circle r="46" fill="#8b95a1" />
      <circle r="36" fill="#a9b2bc" />
      <circle r="9" fill="#59626e" />
    </svg>
  );
}
