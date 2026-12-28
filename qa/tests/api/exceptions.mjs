/** Where a route rightly answers in another way than the rule for all routes. Every line has a reason. */

/** Fields that the server repairs instead of refusing them, handler → fields. */
export const LENIENT = {};
/** Routes with a part in the address that is not a record of one person. */
const place = 'The part in the address is a fixed word, not a record of a person.';
export const SHARED = {
  'PUT /job-sources/:key': place, 'POST /job-sources/:key/health': place, 'GET /presence/studio/:type': place, 'PUT /presence/studio/:type/current': place, 'POST /accounts/:id/revoke': place, 'POST /accounts/:id/test': place,
  'PUT /settings/ai/providers/:id': place, 'DELETE /settings/ai/providers/:id': place, 'POST /settings/ai/providers/:id/test': place,
};
/** Routes that need more than one call before. The named file does it. */
const at = (f) => `Tested in qa/tests/${f}.`;
const flows = at('api/flows.spec.mjs');
export const OWN_TEST = {
  'DELETE /auth/sessions/:id': at('security/login.spec.mjs'), 'GET /backup/:name/file': flows, 'POST /backup/:name/check': flows, 'POST /backup/:name/restore': flows, 'DELETE /backup/:name': flows,
  'PATCH /mcp/servers/:id/tools/:name': at('integrations/services.spec.mjs'), 'POST /mcp/servers/:id/tools/:name/call': at('integrations/services.spec.mjs'), 'POST /contacts/merges/:id/undo': flows, 'PATCH /resume-checks/:id/issues/:key': flows, 'PATCH /resume-suggestions/:id': flows,
  'POST /github/repos/:id/include': at('integrations/services.spec.mjs'), 'DELETE /email/scheduled/:id': at('integrations/services.spec.mjs'), 'PATCH /email/messages/:id': at('integrations/services.spec.mjs'), 'DELETE /freelance/projects/:id/log/:kind/:entry': flows, 'DELETE /freelance/invoices/:id/payments/:payment': flows, 'DELETE /job-sources/custom/:key': flows,
  'GET /applications/:id/versions/:version': flows, 'GET /freelance/projects/:id/scope/export': flows, 'GET /freelance/:id/proposal/compare': flows, 'GET /freelance/:id/proposal/export': flows, 'GET /inbox/thread': flows,
  'GET /capture/check': flows, 'GET /resumes/:id/tailoring': flows, 'GET /resumes/:id/file': flows, 'GET /resumes/:id/import': flows,
};
/** Reading routes that need a certain question or rightly send the browser on. */
export const ANSWERS = {
  'GET /contacts/merge-preview': (x) => ({ query: { keep: x.contact, other: x.recruiter } }), 'GET /companies/compare': (x) => ({ query: { ids: `${x.company},${x.company2}` } }), 'GET /presence/studio/:type': () => ({ path: '/presence/studio/linkedin_headline' }),
  'GET /growth/plan/export': () => ({ query: { role: 'Full Stack Developer' } }), 'GET /resumes/sent': (x) => ({ query: { contactId: x.recruiter } }), 'GET /resumes/:id/open': () => ({ query: { number: 1 } }), 'GET /github/gaps': (x) => ({ query: { jobId: x.job } }),
  // Somebody opens the address of Google by hand: back to the page, without a word of what was wrong inside.
  'GET /email/gmail/callback': () => ({ status: 302 }), 'GET /mcp/oauth/callback': () => ({ status: 302 }),
};
