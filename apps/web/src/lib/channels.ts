export const CHANNEL_LABEL: Record<string, string> = { email: 'Email', linkedin_message: 'LinkedIn message', linkedin_connection: 'LinkedIn connection note', linkedin: 'LinkedIn', whatsapp: 'WhatsApp', phone: 'Phone', meeting: 'Meeting', in_person: 'In person', video_call: 'Video call', other: 'Other' };
export const shortChannel = (c: string | null | undefined) => (/^linkedin/.test(c ?? '') ? 'LinkedIn' : (CHANNEL_LABEL[c ?? ''] ?? 'Message'));
/** A connection request on LinkedIn takes a short note only. */
export const NOTE_MAX = 300;
