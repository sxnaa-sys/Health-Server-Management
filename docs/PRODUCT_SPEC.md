# Product specification

**Manito Health Services Management System with Patient Records, Appointment Scheduling and SMS Reminder** serves the Rural Health Unit in Manito, Albay, Philippines. The responsive web application will support English and Filipino and use Manila operational time.

## Objectives

1. Maintain patient records and visit history with authorized access.
2. Coordinate appointments, provider availability and appointment capacity.
3. Provide privacy-conscious SMS confirmations and reminders.
4. Manage accounts, recovery, access controls and audit trails.
5. Provide operational reporting and monitoring for the RHU.

## Approved roles and future features

| Role    | Planned capabilities                                                                                                                                                                                                                                                              |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ADMIN   | Authenticate, view operational metrics, manage Doctor accounts and authorized Patient profiles, review and approve appointments, cancel or reschedule appointments, maintain services and doctor schedules, monitor SMS, review reports and audit logs, and manage configuration. |
| DOCTOR  | Authenticate, view a personalized dashboard, manage assigned appointments, view authorized records and visit history, document approved visit and service information, manage availability, complete appointments, and monitor appointment statuses.                              |
| PATIENT | Register, authenticate, manage a personal profile, browse services and availability, request appointments, track status, request cancellation or rescheduling, receive SMS reminders, view personal appointment history, and recover access.                                      |

New profiles originate from verified adult self-registration or online guardian-assisted registration. The guardian verifies their own mobile number, and the dependent does not need a separate account. Administrators may search and filter registered profiles, correct permitted demographics, review duplicates and guardian relationships, and archive or restore profiles. Patient access is restricted to authorized information about themselves. Doctors require appropriate authorization for records. Clinical access for administrators requires explicit authorization independent of operational rights.

## Phase 1 and scope boundaries

Phase 1 delivers the development foundation, bilingual welcome and not-found views, service checks, configuration, testing and architecture documentation. The account, clinical, scheduling, SMS delivery and reporting workflows require approval in their respective phases.

Excluded from scope are automated medical diagnosis, AI medical recommendations, automated treatment, electronic prescriptions, pharmacy inventory, medicine dispensing, laboratory management, medical imaging, billing, online payments, insurance claims, hospital admission management, ambulance tracking, telemedicine and external hospital integration.

Phase 4.2 implements the Administrator Patient Directory and Management feature using existing verified online patient profiles. Administrators can search, correct administrative details, review duplicates, access the existing guardian review workflow, and archive or restore records. Patient account creation, credential assignment, and manual profile creation remain outside Administrator permissions.

Phase 4.4 lets authorized Doctors document consultations for existing patient profiles, save and resume drafts, finalize records, append corrections and prepare private clinical summaries. The approved online registration workflows remain the sole entry point for new patient profiles.
