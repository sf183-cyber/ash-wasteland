// SVG Icon set — dark fantasy style, unified line/duotone
interface IconProps {
  size?: number;
  className?: string;
  color?: string;
}

function SvgWrap({ size = 16, color = 'currentColor', children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ display: 'inline-block', verticalAlign: 'middle' }}
    >
      {children}
    </svg>
  );
}

export function SwordIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <path d="M4 20L8 16" />
      <path d="M8 16L19 5L19 4L18 3L17 3L6 14" />
      <path d="M8 16L6 14" />
      <path d="M10 18L8 16" />
      <path d="M6 14L4 12" />
      <circle cx="3" cy="21" r="1" fill={color} stroke="none" />
    </SvgWrap>
  );
}

export function ShieldIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <path d="M12 3L4 6V12C4 17 8 21 12 22C16 21 20 17 20 12V6L12 3Z" />
      <path d="M12 8V16" strokeOpacity="0.5" />
      <path d="M8 12H16" strokeOpacity="0.5" />
    </SvgWrap>
  );
}

export function HeartIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <path d="M12 21C12 21 3 14 3 8.5C3 5.5 5.5 3 8.5 3C10.5 3 12 4.5 12 4.5C12 4.5 13.5 3 15.5 3C18.5 3 21 5.5 21 8.5C21 14 12 21 12 21Z" />
    </SvgWrap>
  );
}

export function FlameIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <path d="M12 2C12 2 4 9 4 14C4 18.5 7.5 21 12 21C16.5 21 20 18.5 20 14C20 9 12 2 12 2Z" />
      <path d="M12 21C12 21 9 18 9 15C9 13 10 11 12 11C14 11 15 13 15 15C15 18 12 21 12 21Z" strokeOpacity="0.6" />
    </SvgWrap>
  );
}

export function StarIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <polygon points="12,2 15,9 22,9.5 17,14 18.5,21 12,17.5 5.5,21 7,14 2,9.5 9,9" />
    </SvgWrap>
  );
}

export function QuestionIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 9C9 7 10.5 5.5 12 5.5C13.5 5.5 15 7 15 8.5C15 10.5 12 11 12 14" />
      <circle cx="12" cy="18" r="0.8" fill={color} stroke="none" />
    </SvgWrap>
  );
}

export function CoinIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 9H15" strokeOpacity="0.6" />
      <path d="M9 12H15" strokeOpacity="0.6" />
      <path d="M9 15H15" strokeOpacity="0.6" />
      <path d="M12 6V18" strokeOpacity="0.4" />
    </SvgWrap>
  );
}

export function DiamondIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <polygon points="12,2 22,12 12,22 2,12" />
      <path d="M2 12H22" strokeOpacity="0.4" />
      <path d="M12 2L8 12L12 22" strokeOpacity="0.4" />
      <path d="M12 2L16 12L12 22" strokeOpacity="0.4" />
    </SvgWrap>
  );
}

export function CrownIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <path d="M3 8L6 4L12 7L18 4L21 8L19 18H5L3 8Z" />
      <path d="M3 8H21" strokeOpacity="0.5" />
      <circle cx="6" cy="4" r="1" fill={color} stroke="none" />
      <circle cx="12" cy="2" r="1" fill={color} stroke="none" />
      <circle cx="18" cy="4" r="1" fill={color} stroke="none" />
    </SvgWrap>
  );
}

export function SkullIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <path d="M12 3C7 3 4 7 4 12C4 15 5 17 6 18V21H9V18H10V21H12V18H14V21H15V18C16 17 17 15 17 12C17 7 14 3 12 3Z" />
      <circle cx="9" cy="12" r="1.5" fill={color} stroke="none" />
      <circle cx="15" cy="12" r="1.5" fill={color} stroke="none" />
      <path d="M10 16V18M12 16V18M14 16V18" strokeOpacity="0.5" />
    </SvgWrap>
  );
}

export function BoneIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <path d="M6 4C6 4 3 6 3 9C3 11 5 12 6 12" />
      <path d="M6 4C6 4 9 2 12 3C14 4 15 6 14 8" />
      <line x1="6" y1="4" x2="14" y2="20" />
      <path d="M18 4C18 4 21 6 21 9C21 11 19 12 18 12" />
      <path d="M18 4C18 4 15 2 12 3C10 4 9 6 10 8" />
      <path d="M6 20C6 20 9 22 12 21C14 20 15 18 14 16" />
      <path d="M18 20C18 20 21 18 21 15C21 13 19 12 18 12" />
    </SvgWrap>
  );
}

export function PotionIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <rect x="9" y="2" width="6" height="3" rx="1" />
      <path d="M7 8V12C7 12 4 15 4 18C4 21 7 22 12 22C17 22 20 21 20 18C20 15 17 12 17 12V8H7Z" />
      <path d="M9 14H15" strokeOpacity="0.4" />
    </SvgWrap>
  );
}

export function ScrollIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <path d="M6 3H18C19 3 20 4 20 5V19C20 20 19 21 18 21H6C4 21 3 19 3 19V6C3 4 5 3 6 3Z" />
      <path d="M3 19C3 19 4 17 6 17H18V19C18 20 17 21 16 21H6C4 21 3 19 3 19Z" strokeOpacity="0.5" />
      <path d="M7 8H17M7 11H17M7 14H13" strokeOpacity="0.4" />
    </SvgWrap>
  );
}

export function ArrowUpIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <path d="M12 3V21" />
      <path d="M5 10L12 3L19 10" />
    </SvgWrap>
  );
}

export function ArrowDownIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <path d="M12 3V21" />
      <path d="M5 14L12 21L19 14" />
    </SvgWrap>
  );
}

export function EnergyIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <path d="M13 2L4 14H11L11 22L20 10H13L13 2Z" />
    </SvgWrap>
  );
}

export function ShopIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <path d="M3 9L5 3H19L21 9" />
      <path d="M3 9V19C3 20 4 21 5 21H19C20 21 21 20 21 19V9" />
      <path d="M3 9C3 9 5 12 12 12C19 12 21 9 21 9" strokeOpacity="0.5" />
      <rect x="9" y="14" width="6" height="7" strokeOpacity="0.4" />
    </SvgWrap>
  );
}

export function WarriorIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <circle cx="12" cy="6" r="3" />
      <path d="M5 21C5 17 8 14 12 14C16 14 19 17 19 21" />
      <path d="M9 9L12 13L15 9" strokeOpacity="0.5" />
      <path d="M3 6L7 8M21 6L17 8" strokeOpacity="0.4" />
    </SvgWrap>
  );
}

export function NecroIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <circle cx="12" cy="7" r="4" />
      <path d="M7 12L12 10L17 12" />
      <path d="M5 21C5 17 8 14 12 14C16 14 19 17 19 21" />
      <path d="M10 7L12 9L14 7" strokeOpacity="0.5" />
      <circle cx="10.5" cy="6.5" r="1" fill={color} stroke="none" />
      <circle cx="13.5" cy="6.5" r="1" fill={color} stroke="none" />
    </SvgWrap>
  );
}

export function TrophyIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <path d="M7 3H17V12C17 15 15 17 12 17C9 17 7 15 7 12V3Z" />
      <path d="M7 5H5C3 5 3 8 5 9H7" strokeOpacity="0.5" />
      <path d="M17 5H19C21 5 21 8 19 9H17" strokeOpacity="0.5" />
      <path d="M10 17V20M14 17V20" />
      <path d="M8 21H16" />
    </SvgWrap>
  );
}

export function BackpackIcon({ size = 16, color }: IconProps) {
  return (
    <SvgWrap size={size} color={color}>
      <rect x="6" y="8" width="12" height="12" rx="2" />
      <path d="M9 8V5C9 3 15 3 15 5V8" />
      <path d="M10 13H14M10 16H14" strokeOpacity="0.5" />
    </SvgWrap>
  );
}
