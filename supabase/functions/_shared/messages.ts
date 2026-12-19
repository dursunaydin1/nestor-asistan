// The words of a notification outside the app, shared by e-mail and push. They leave our
// systems, so they name no client and no phone number: the app shows the rest.
export function notificationText(
  kind: string,
  propertyTitle: string | null,
): { title: string; body: string } {
  const property = propertyTitle ?? 'Bir portföy';
  switch (kind) {
    case 'match':
      return {
        title: 'Yeni eşleşme',
        body: `${property}, açtığınız bir müşteri talebiyle eşleşti.`,
      };
    case 'property_match':
      return {
        title: 'Portföyünüz eşleşti',
        body: `${property} portföyünüz bir müşteri talebiyle eşleşti.`,
      };
    case 'change_request':
      return {
        title: 'Portföy için düzeltme isteği',
        body: `Bir ekip arkadaşınız ${propertyTitle ?? 'bir portföy'} için düzeltme istedi.`,
      };
    case 'phone_conflict':
      return {
        title: 'Telefon numarası çakışması',
        body: 'Bir ekip arkadaşınız, başka bir danışmanın kayıtlı müşterisinin telefon numarasını eklemek istedi.',
      };
    default:
      return { title: 'Yeni bildirim', body: 'Yeni bir bildiriminiz var.' };
  }
}

export const notificationsPath = '/daha-fazla/bildirimler';
