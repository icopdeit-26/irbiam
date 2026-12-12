# IRBIAMS
Integrated Risk-Based Internal Audit Management System.

Development repository. Not certified for production or real bank data. All demonstration data must be synthetic. Changes require independent review, CI and bank acceptance before release.

Deployment preparation: [synthetic pilot runbook](docs/deployment-runbook.md). Copy `.env.example` values into the approved secret store; never commit secrets. `/health` is liveness, `/ready` is technical dependency readiness, not production approval.
