import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import { TextInput } from '../../components/forms/Fields.jsx';
import { formatCalendarRange } from '../../utils/date-time.js';
import { presets, reportingRange, validRange } from './reporting.js';

export function DashboardDateFilter({ period, onChange, today }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [dates, setDates] = useState(period.range);
  const [error, setError] = useState(false);
  function apply(event) {
    event.preventDefault();
    if (!validRange(dates)) {
      setError(true);
      event.currentTarget.querySelector('input')?.focus();
      return;
    }
    onChange({ preset: 'custom', range: dates });
    setOpen(false);
  }
  const controls = presets.filter((key) => key !== 'custom');
  return (
    <div className="admin-date">
      <div
        className="admin-date-options"
        role="group"
        aria-label={t('admin.period')}
      >
        {controls.map((key) => (
          <Button
            key={key}
            variant={period.preset === key ? 'secondary' : 'ghost'}
            aria-pressed={period.preset === key}
            onClick={() =>
              onChange({ preset: key, range: reportingRange(key, today) })
            }
          >
            {t(`admin.${key}`)}
          </Button>
        ))}
        <Dialog
          title={t('admin.custom')}
          open={open}
          onOpenChange={(visible) => {
            if (visible) {
              setDates(period.range);
              setError(false);
            }
            setOpen(visible);
          }}
          trigger={
            <Button
              variant={period.preset === 'custom' ? 'secondary' : 'ghost'}
              leadingIcon={<CalendarDays size={16} aria-hidden="true" />}
            >
              {t('admin.custom')}
            </Button>
          }
        >
          <form className="mh-stack mt-3" noValidate onSubmit={apply}>
            {['start', 'end'].map((key) => (
              <TextInput
                key={key}
                type="date"
                required
                label={t(`ui.${key}Date`)}
                value={dates[key]}
                error={
                  key === 'end' && error && !validRange(dates)
                    ? t('admin.invalidRange')
                    : undefined
                }
                onChange={(event) =>
                  setDates({ ...dates, [key]: event.target.value })
                }
              />
            ))}
            <div className="mh-inline">
              <Button type="submit" variant="primary">
                {t('admin.apply')}
              </Button>
              <Button onClick={() => setOpen(false)}>{t('ui.cancel')}</Button>
              <Button
                variant="ghost"
                onClick={() => {
                  onChange({
                    preset: 'month',
                    range: reportingRange('month', today),
                  });
                  setOpen(false);
                }}
              >
                {t('admin.reset')}
              </Button>
            </div>
          </form>
        </Dialog>
      </div>
      <p className="admin-period text-small text-muted" aria-live="polite">
        {formatCalendarRange(
          period.range.start,
          period.range.end,
          i18n.resolvedLanguage,
        )}{' '}
        · Asia/Manila
      </p>
    </div>
  );
}
