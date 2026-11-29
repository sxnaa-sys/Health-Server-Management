# Consultation preview

The encounter header derives its reference, patient and clinician identifiers, appointment and Manila start time from permitted context. Clinician-authored text areas cover the patient's reported concern, observations, summary, follow-up and additional notes. Only the summary is provisionally required for preview completion. Final fields and clinical workflow policy require RHU approval.

Notes can be edited, saved and resumed. They stay in memory, with a simulated save timestamp, an unsaved indicator and confirmation for explicit discard. Unsaved edits can survive navigation within the preview. Active edits trigger a browser unload warning where supported. Exit Preview clears both saved and unsaved notes.

Completing a visit records a simulated timestamp, sets the appointment to completed and finalizes the preview for read-only viewing. Production amendments will require authorized auditable corrections. Clinical text is never sent to a server or saved to browser persistence.
