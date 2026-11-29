import { useTranslation } from 'react-i18next';
import symbol from '../assets/brand/logos/manito-health-symbol.svg';
import compact from '../assets/brand/logos/manito-health-compact.svg';
import dark from '../assets/brand/logos/manito-health-monochrome-dark.svg';
import white from '../assets/brand/logos/manito-health-monochrome-white.svg';

const marks = { symbol, compact, dark, white };

export function BrandLogo({
  variant = 'horizontal',
  tone,
  size = 40,
  subtitle = true,
  decorative = false,
  compactMark = false,
}) {
  const { t } = useTranslation();
  const markOnly = variant === 'symbol' || variant === 'compact';
  const src =
    marks[
      tone ?? (variant === 'compact' || compactMark ? 'compact' : 'symbol')
    ];
  const mark = (
    <img
      src={src}
      width={size}
      height={size}
      alt={markOnly && !decorative ? t('brand') : ''}
      className="brand-symbol"
    />
  );

  if (markOnly) return mark;

  return (
    <span
      className="brand-lockup"
      data-layout={variant}
      data-tone={tone}
      aria-hidden={decorative || undefined}
    >
      {mark}
      <span>
        <strong>{t('brand')}</strong>
        {subtitle && <small>{t('facility')}</small>}
      </span>
    </span>
  );
}
