function buildWaMeLink(phoneNumber, message = '') {
  const digits = String(phoneNumber || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  const query = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${digits}${query}`;
}

// v2 stub for future WhatsApp Business Cloud API integration
async function sendWhatsAppBusinessTemplate() {
  return { sent: false, reason: 'WhatsApp Business API is disabled in v1; use wa.me link.' };
}

module.exports = {
  buildWaMeLink,
  sendWhatsAppBusinessTemplate,
};
