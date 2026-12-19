import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Route, Routes } from 'react-router';
import { FoundationLayout } from '../layouts/FoundationLayout.jsx';
import { PublicLayout } from '../layouts/PublicLayout.jsx';
import { PublicLandingPage } from '../pages/PublicLandingPage.jsx';
import { NotFoundPage } from '../pages/NotFoundPage.jsx';
import { Protected, PublicOnly } from './SessionRoutes.jsx';
import { authPaths } from '../features/auth/paths.js';

const StaffSetup = lazy(() => import('../features/auth/StaffSetup.jsx'));
const StaffWorkspace = lazy(async () => ({
  default: (await import('../features/auth/StaffSetup.jsx')).StaffHome,
}));

function StaffHome() {
  return (
    <Suspense fallback={<PreviewLoading />}>
      <StaffWorkspace />
    </Suspense>
  );
}
const PatientPortal = lazy(
  () => import('../features/patient/PatientPortal.jsx'),
);
const AuthLayout = lazy(() => import('../features/auth/AuthLayout.jsx'));
const AuthScreen = lazy(() => import('../features/auth/AuthScreen.jsx'));
const AuthShowcase = import.meta.env.DEV
  ? lazy(() => import('../features/auth/AuthShowcase.jsx'))
  : null;

const AdminPreview = import.meta.env.DEV
  ? lazy(() => import('../features/admin/AdminPreview.jsx'))
  : null;

const DoctorPreview = import.meta.env.DEV
  ? lazy(() => import('../features/doctor/DoctorPreview.jsx'))
  : null;

const PatientPreview = import.meta.env.DEV
  ? lazy(() => import('../features/patient/PatientPreview.jsx'))
  : null;

const DevelopmentLayout = import.meta.env.DEV
  ? lazy(() => import('../layouts/DevelopmentLayout.jsx'))
  : null;
const WelcomePage = import.meta.env.DEV
  ? lazy(() =>
      import('../pages/WelcomePage.jsx').then((module) => ({
        default: module.WelcomePage,
      })),
    )
  : null;
const BrandPreview = import.meta.env.DEV
  ? lazy(() => import('../pages/dev/BrandPreview.jsx'))
  : null;
const ComponentShowcase = import.meta.env.DEV
  ? lazy(() => import('../pages/dev/ComponentShowcase.jsx'))
  : null;

function PreviewLoading() {
  const { t } = useTranslation();
  return <p role="status">{t('ui.loading')}</p>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<PublicLandingPage />} />
      </Route>
      <Route
        element={
          <Suspense fallback={<PreviewLoading />}>
            <AuthLayout />
          </Suspense>
        }
      >
        <Route path="staff/setup" element={<StaffSetup />} />
        {authPaths.map((path) => (
          <Route
            key={path}
            path={path}
            element={
              <Suspense fallback={<PreviewLoading />}>
                {['login', 'register'].includes(path) ? (
                  <PublicOnly>
                    <AuthScreen path={path} />
                  </PublicOnly>
                ) : (
                  <AuthScreen path={path} />
                )}
              </Suspense>
            }
          />
        ))}
      </Route>
      <Route
        path="patient/*"
        element={
          <Protected role="PATIENT">
            <Suspense fallback={<PreviewLoading />}>
              <PatientPortal />
            </Suspense>
          </Protected>
        }
      />
      <Route
        path="admin/*"
        element={
          <Protected role="ADMIN">
            <StaffHome />
          </Protected>
        }
      />
      <Route
        path="doctor/*"
        element={
          <Protected role="DOCTOR">
            <StaffHome />
          </Protected>
        }
      />
      {import.meta.env.DEV && (
        <Route
          path="dev/patient/*"
          element={
            <Suspense fallback={<PreviewLoading />}>
              <PatientPreview />
            </Suspense>
          }
        />
      )}
      {import.meta.env.DEV && (
        <Route
          path="dev/doctor/*"
          element={
            <Suspense fallback={<PreviewLoading />}>
              <DoctorPreview />
            </Suspense>
          }
        />
      )}
      {import.meta.env.DEV && (
        <Route
          path="dev/admin/*"
          element={
            <Suspense fallback={<PreviewLoading />}>
              <AdminPreview />
            </Suspense>
          }
        />
      )}
      {import.meta.env.DEV && (
        <Route
          path="dev"
          element={
            <Suspense fallback={<PreviewLoading />}>
              <DevelopmentLayout />
            </Suspense>
          }
        >
          <Route
            index
            element={
              <Suspense fallback={<PreviewLoading />}>
                <WelcomePage />
              </Suspense>
            }
          />
          <Route
            path="brand"
            element={
              <Suspense fallback={<PreviewLoading />}>
                <BrandPreview />
              </Suspense>
            }
          />
          <Route
            path="auth"
            element={
              <Suspense fallback={<PreviewLoading />}>
                <AuthShowcase />
              </Suspense>
            }
          />
          <Route
            path="components"
            element={
              <Suspense fallback={<PreviewLoading />}>
                <ComponentShowcase />
              </Suspense>
            }
          />
        </Route>
      )}
      <Route element={<FoundationLayout />}>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
