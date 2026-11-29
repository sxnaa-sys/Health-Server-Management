import { useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Globe2,
  HeartHandshake,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BrandLogo } from '../../components/BrandLogo.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { LanguageSelector } from '../../components/LanguageSelector.jsx';
import conceptA from '../../assets/brand/concepts/manito-health-concept-a.svg';
import conceptB from '../../assets/brand/concepts/archive/manito-health-concept-b.svg';
import conceptC from '../../assets/brand/concepts/archive/manito-health-concept-c.svg';
import horizontal from '../../assets/brand/logos/manito-health-horizontal.svg';
import stacked from '../../assets/brand/logos/manito-health-stacked.svg';
import en from './brand-preview.en.json';
import fil from './brand-preview.fil.json';
import './brand-preview.css';

const concepts = [conceptA, conceptB, conceptC];
const colors = [
  'primary',
  'interactive',
  'dark-teal',
  'light-teal',
  'background',
  'surface',
  'main',
  'secondary',
  'border',
  'success',
  'warning',
  'error',
  'information',
];
const typography = [
  'text-display',
  'text-page',
  'text-section',
  'text-card',
  'text-body',
  'text-small',
  'text-caption',
];
const spacing = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24];
const radii = [
  'rounded-xs',
  'rounded-sm',
  'rounded-md',
  'rounded-lg',
  'rounded-xl',
  'rounded-full',
];
const shadows = [
  'shadow-flat',
  'shadow-card',
  'shadow-raised',
  'shadow-dropdown',
  'shadow-dialog',
];
const icons = [Globe2, CalendarDays, CheckCircle2, HeartHandshake];

function Specimen({ title, children }) {
  return (
    <Card>
      <h2 className="mb-5 text-section font-bold">{title}</h2>
      {children}
    </Card>
  );
}

export default function BrandPreview() {
  const { i18n, t } = useTranslation();
  const copy = i18n.resolvedLanguage === 'fil' ? fil : en;
  const [playing, setPlaying] = useState(false);

  return (
    <div className="brand-preview">
      <div>
        <p className="text-small font-semibold text-interactive">
          {t('phase')}
        </p>
        <h1 className="mt-2 text-page font-bold">{copy.title}</h1>
        <p className="mt-2 max-w-2xl text-muted">{copy.intro}</p>
      </div>
      <Specimen title={copy.conceptsTitle}>
        <div className="preview-grid">
          {concepts.map((src, index) => (
            <figure className="preview-tile" key={src}>
              <img src={src} alt="" width="80" height="80" />
              <figcaption>
                <h3 className="text-card font-bold">
                  {copy.concepts[index][0]}
                </h3>
                <p className="text-small text-muted">
                  {copy.concepts[index][1]}
                </p>
              </figcaption>
            </figure>
          ))}
        </div>
      </Specimen>
      <Specimen title={copy.variantsTitle}>
        <div className="preview-grid">
          <figure className="preview-tile">
            <BrandLogo variant="symbol" size={64} decorative />
            <figcaption>{copy.variants[0]}</figcaption>
          </figure>
          <figure className="preview-tile">
            <BrandLogo decorative />
            <figcaption>{copy.variants[1]}</figcaption>
            <a
              className="preview-link"
              href={horizontal}
              download="manito-health-horizontal.svg"
            >
              {copy.svg}
            </a>
          </figure>
          <figure className="preview-tile">
            <BrandLogo variant="stacked" size={52} decorative />
            <figcaption>{copy.variants[2]}</figcaption>
            <a
              className="preview-link"
              href={stacked}
              download="manito-health-stacked.svg"
            >
              {copy.svg}
            </a>
          </figure>
          <figure className="preview-tile">
            <BrandLogo variant="compact" size={48} decorative />
            <figcaption>{copy.variants[3]}</figcaption>
          </figure>
          <figure className="preview-tile">
            <BrandLogo variant="symbol" tone="dark" size={64} decorative />
            <figcaption>{copy.variants[4]}</figcaption>
          </figure>
          <figure className="preview-tile preview-dark">
            <BrandLogo variant="symbol" tone="white" size={64} decorative />
            <figcaption>{copy.variants[5]}</figcaption>
          </figure>
        </div>
        <div className="mt-5 flex flex-wrap items-end gap-5">
          {[16, 24, 32, 48].map((size) => (
            <figure
              className="grid justify-items-center gap-2 text-small"
              key={size}
            >
              <BrandLogo
                variant={size === 16 ? 'compact' : 'symbol'}
                size={size}
                decorative
              />
              <figcaption>{size} px</figcaption>
            </figure>
          ))}
        </div>
      </Specimen>
      <Specimen title={copy.palette}>
        <ul className="preview-grid">
          {colors.map((color, index) => {
            const token = `--color-${color}`;
            const hex = getComputedStyle(document.documentElement)
              .getPropertyValue(token)
              .trim();
            return (
              <li className="preview-tile" key={color}>
                <span
                  className="preview-swatch"
                  style={{ backgroundColor: `var(${token})` }}
                />
                <span>
                  {copy.colors[index]}{' '}
                  <code className="text-small text-muted">
                    {hex.toUpperCase()}
                  </code>
                </span>
              </li>
            );
          })}
        </ul>
      </Specimen>
      <Specimen title={copy.type}>
        <ul className="grid gap-3">
          {typography.map((type, index) => (
            <li className={type} key={type}>
              {copy.types[index]}
            </li>
          ))}
        </ul>
        <div className="mt-5 flex flex-wrap gap-4">
          {['font-normal', 'font-medium', 'font-semibold', 'font-bold'].map(
            (weight, index) => (
              <span key={weight} className={weight}>
                {copy.weights[index]}
              </span>
            ),
          )}
          <span className="text-card tabular-nums">1,024</span>
        </div>
      </Specimen>
      <Specimen title={copy.spacing}>
        <ul className="preview-scales">
          {spacing.map((step) => (
            <li key={step} className="grid gap-2 text-small">
              <span
                className="h-2 max-w-full rounded-full bg-interactive"
                style={{ width: `calc(var(--spacing) * ${step})` }}
              />
              {step * 4} px
            </li>
          ))}
        </ul>
      </Specimen>
      <Specimen title={copy.radius}>
        <ul className="preview-scales">
          {radii.map((radius, index) => (
            <li key={radius} className="grid gap-2 text-small">
              <span
                className={`size-12 border border-interactive bg-light-teal ${radius}`}
              />
              {index === radii.length - 1
                ? copy.full
                : `${[4, 6, 8, 12, 16][index]} px`}
            </li>
          ))}
        </ul>
      </Specimen>
      <Specimen title={copy.elevation}>
        <ul className="preview-scales">
          {shadows.map((shadow, index) => (
            <li
              className={`rounded-md border border-border p-3 text-small ${shadow}`}
              key={shadow}
            >
              {copy.shadows[index]}
            </li>
          ))}
          <li className="rounded-md border border-border bg-overlay p-3 text-small text-main">
            <span className="rounded-xs bg-surface px-1">
              {copy.shadows[5]}
            </span>
          </li>
        </ul>
      </Specimen>
      <Specimen title={copy.icons}>
        <ul className="flex flex-wrap gap-5">
          {icons.map((Icon, index) => {
            const size = [16, 20, 24, 32][index];
            return (
              <li
                className="grid justify-items-center gap-2 text-small"
                key={size}
              >
                <Icon size={size} aria-hidden="true" />
                {size} px
              </li>
            );
          })}
        </ul>
      </Specimen>
      <Specimen title={copy.access}>
        <p className="mb-4 text-small text-muted">{copy.accessHelp}</p>
        <div className="flex flex-wrap items-center gap-4">
          <LanguageSelector />
          <Button
            onClick={() => setPlaying((value) => !value)}
            aria-pressed={playing}
          >
            {copy.motion}
          </Button>
          <BrandLogo
            key={String(playing)}
            variant="symbol"
            size={40}
            decorative
          />
          <span className="state" data-state="ready">
            <CheckCircle2 size={16} aria-hidden="true" />
            {t('states.ready')}
          </span>
        </div>
        <div
          className="preview-motion mt-3"
          key={`motion-${playing}`}
          data-playing={playing}
        >
          {copy.motionSample}
        </div>
      </Specimen>
    </div>
  );
}
