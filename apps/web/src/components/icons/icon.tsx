import type { ReactElement } from 'react';

export type IconName =
  | 'play'
  | 'pause'
  | 'next'
  | 'previous'
  | 'volume'
  | 'home'
  | 'search'
  | 'musicNote'
  | 'heart'
  | 'heartFilled'
  | 'more'
  | 'plus'
  | 'clock'
  | 'library'
  | 'shuffle'
  | 'check'
  | 'chevronRight';

/** Outline shapes use the text color as their line; filled shapes use it as their fill. */
const strokeProps = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

const heartPath =
  'M12 20.5s-7.5-4.6-9.2-9.3C1.6 7.6 3.7 4.5 7 4.5c2 0 3.5 1.1 5 3 1.5-1.9 3-3 5-3 3.3 0 5.4 3.1 4.2 6.7-1.7 4.7-9.2 9.3-9.2 9.3z';

const shapes: Record<IconName, ReactElement> = {
  play: (
    <path d="M8 5.14v13.72a1 1 0 0 0 1.53.85l10.8-6.86a1 1 0 0 0 0-1.7L9.53 4.29A1 1 0 0 0 8 5.14z" />
  ),
  pause: <path d="M6.5 4h4v16h-4zM13.5 4h4v16h-4z" />,
  next: <path d="M5 6.5v11l8.5-5.5zM15.5 6h3v12h-3z" />,
  previous: <path d="M19 6.5v11l-8.5-5.5zM5.5 6h3v12h-3z" />,
  volume: (
    <>
      <path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4z" />
      <path
        d="M15.5 9.2a4 4 0 0 1 0 5.6M18 6.8a7.5 7.5 0 0 1 0 10.4"
        {...strokeProps}
      />
    </>
  ),
  home: (
    <path d="M12 3.2 3 10.6V20a1 1 0 0 0 1 1h5v-6h6v6h5a1 1 0 0 0 1-1v-9.4z" />
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" {...strokeProps} />
      <path d="m16 16 4.5 4.5" {...strokeProps} />
    </>
  ),
  heart: <path d={heartPath} {...strokeProps} />,
  heartFilled: <path d={heartPath} />,
  more: (
    <>
      <circle cx="5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="19" cy="12" r="1.8" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" {...strokeProps} />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" {...strokeProps} />
      <path d="M12 7.5V12l3 2" {...strokeProps} />
    </>
  ),
  library: <path d="M5 4v16M10 4v16M14.5 5.5l4 14" {...strokeProps} />,
  shuffle: (
    <path
      d="M4 7h3.5c5 0 5 10 10 10H20M4 17h3.5c1.6 0 2.7-.8 3.6-2M13.4 9c.9-1.2 2-2 3.6-2H20M18 5l2 2-2 2M18 15l2 2-2 2"
      {...strokeProps}
    />
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7" {...strokeProps} />,
  chevronRight: <path d="M9 6l6 6-6 6" {...strokeProps} />,
  musicNote: (
    <>
      <path d="M9 17.5V6.2l10-2v11.3" {...strokeProps} />
      <circle cx="6.5" cy="17.5" r="2.5" />
      <circle cx="16.5" cy="15.5" r="2.5" />
    </>
  ),
};

/** A small decorative icon. Put the meaning in the button's label, not in the icon. */
export function Icon({ name }: { name: IconName }): ReactElement {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      {shapes[name]}
    </svg>
  );
}
