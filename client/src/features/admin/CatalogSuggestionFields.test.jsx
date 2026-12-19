import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it } from 'vitest';
import { createAppI18n } from '../../app/i18n.js';
import { CatalogSuggestionFields } from './CatalogSuggestionFields.jsx';
import {
  serviceCategorySuggestions,
  specialtySuggestions,
} from './catalog-suggestions.js';

async function setup(kind, suggestions, language = 'en') {
  const i18n = createAppI18n();
  await i18n.changeLanguage(language);
  const c = (key) => i18n.t(`${kind}.${key}`);
  render(
    <I18nextProvider i18n={i18n}>
      <CatalogSuggestionFields {...{ c, suggestions }} />
    </I18nextProvider>,
  );
}

describe('catalog suggestions', () => {
  it('fills specialty name and stable code from a keyboard-selectable suggestion', async () => {
    const user = userEvent.setup();
    await setup('doctorManagement', specialtySuggestions);
    const picker = screen.getByLabelText('Suggested specialty or custom entry');
    await user.tab();
    expect(picker).toHaveFocus();
    await user.selectOptions(picker, 'FAMILY_MEDICINE');
    expect(screen.getByLabelText('Name *')).toHaveValue('Family Medicine');
    expect(screen.getByLabelText('Specialty code *')).toHaveValue(
      'FAMILY_MEDICINE',
    );
  });

  it('offers custom Filipino category entry with a generated editable code', async () => {
    const user = userEvent.setup();
    await setup('serviceManagement', serviceCategorySuggestions, 'fil');
    await user.selectOptions(
      screen.getByLabelText('Iminungkahing kategorya o sariling ilalagay'),
      'custom',
    );
    await user.type(
      screen.getByLabelText('Pangalan *'),
      'Kalusugan sa Paaralan',
    );
    expect(screen.getByLabelText('Code ng kategorya *')).toHaveValue(
      'KALUSUGAN_SA_PAARALAN',
    );
  });
});
