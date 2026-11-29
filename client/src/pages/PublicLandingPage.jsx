import {
  HeroSection,
  HowItWorksSection,
} from '../features/public/IntroSections.jsx';
import {
  AboutSection,
  CallToActionSection,
  ContactSection,
  EmergencyNotice,
  FAQSection,
  SmsReminderSection,
} from '../features/public/InformationSections.jsx';

export function PublicLandingPage() {
  return (
    <>
      <HeroSection />
      <HowItWorksSection />
      <AboutSection />
      <SmsReminderSection />
      <FAQSection />
      <ContactSection />
      <EmergencyNotice />
      <CallToActionSection />
    </>
  );
}
