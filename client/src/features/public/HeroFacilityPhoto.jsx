import { useState } from 'react';
import { Image } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { facilityPhoto } from './content.js';

function PhotoFrame({ src, objectPosition, alt }) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);

  return (
    <div className="public-hero-photo">
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          fetchPriority="high"
          style={{ objectPosition }}
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="public-photo-placeholder">
          <span className="public-photo-icon">
            <Image size={28} aria-hidden="true" />
          </span>
          <p>{t('public.hero.photoTitle')}</p>
          <small>{t('public.hero.photoPending')}</small>
        </div>
      )}
    </div>
  );
}

export function HeroFacilityPhoto({ photo = facilityPhoto }) {
  const { t } = useTranslation();
  return (
    <PhotoFrame key={photo.src} {...photo} alt={t('public.hero.photoAlt')} />
  );
}
