# Nestor Asistan

**Emlakçının asistanı.** Emlak ofisleri için telefondan, sahada ve internet olmadan da çalışan portföy, müşteri ve talep yönetimi; talep ile mülkü otomatik eşleştirme; hatırlatmalar; vitrin, QR ve belgeler; yapay zekâ destekli öneri, özet ve taslaklar.

> Durum: geliştirme başlangıcı (M0). Pilot hedefi: 22 Şubat 2027.

## Belgeler

Ürün ve planlama belgeleri bu depoda yayımlanmaz.

## Telefona ve bilgisayara kurulum

Uygulama mağazadan indirilmez; bir web uygulamasıdır (PWA) ve ana ekrana eklenince kendi simgesiyle, tam ekran açılır, internet yokken de çalışır. Uygulama "Bugün" ve "Daha fazla" sayfalarında kurulum kartını kendisi gösterir.

- **Android (Chrome):** karttaki "Uygulamayı yükle" düğmesi ya da menü → "Uygulamayı yükle".
- **iPhone / iPad (Safari):** Paylaş → "Ana Ekrana Ekle" → "Ekle". Telefon bildirimleri iPhone'da yalnızca ana ekrandan açılan uygulamada çalışır.
- **Bilgisayar (Chrome, Edge):** karttaki düğme ya da adres çubuğundaki yükle simgesi; uygulama kendi penceresinde açılır. Safari (Mac): Dosya → "Dock'a Ekle".

Kurduktan sonra uygulamayı ana ekrandan açıp internet varken bir kez giriş yapın ve ilk eşitlemenin bitmesini bekleyin; internetsiz çalışma bundan sonra başlar. Güncellemeler kendiliğinden gelir; yeniden yüklemek gerekmez.

## Yığın

Vite + React 19 + TypeScript + Tailwind (PWA) · Supabase (Postgres, Auth, Storage, RLS, Edge Functions) · Dexie (IndexedDB) · Cloudflare Pages · Resend · Vitest + Playwright

## Depo yapısı (hedef)

```
nestor-asistan/
  apps/web/          # PWA
  apps/public/       # herkese açık sayfalar (/p, /q)
  packages/shared/   # tipler, zod şemaları, eşleştirme, brand.ts
  supabase/          # migrations, functions, tests, seed
  scripts/           # bölge verisi, sentetik veri
  e2e/               # Playwright
```

## Test

Hangi değişiklikte hangi testin çalıştırılacağı: [TESTING.md](TESTING.md).

## Kurulum

Gerekenler: Node 24, pnpm 9, Docker ve Supabase CLI (`pnpm exec supabase`).

```sh
pnpm install
pnpm exec supabase start
```

`supabase status` çıktısındaki API adresini ve yayınlanabilir anahtarı `apps/web/.env.local` dosyasına yazın, sonra uygulamayı başlatın:

```sh
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

```sh
pnpm dev
```

## Canlıya alma

```sh
supabase link --project-ref <proje>
supabase db push
supabase functions deploy public-photos
supabase functions deploy deliver-email
supabase functions deploy deliver-push
supabase functions deploy ai-assist
```

İl / ilçe / mahalle verisi `db push` ile gelir (kaynak: [scripts/import-regions](scripts/import-regions/README.md)).

### Bildirim gönderimi (e-posta ve telefon)

Uygulama içi bildirimler her zaman açıktır. Kullanıcı profilinden telefon bildirimini ve e-postayı seçer; sessiz saatlerde gönderim sabahı bekler. Veritabanı her dakika zamanı gelen gönderim var mı bakar, varsa `deliver-email` ve `deliver-push` fonksiyonlarını çağırır. Bir gönderim en çok 5 kez denenir; uygulamada okunan bildirim dışarı gönderilmez; sonradan kapatılan tercih bekleyen gönderimi de durdurur. Dışarı giden metinlerde müşteri adı ve telefon yer almaz. Sonuçlar `notifications` tablosundaki `email_sent_at` / `email_error` ve `push_sent_at` / `push_error` sütunlarında görünür.

**1. Ortak ayarlar (bir kez).** Fonksiyonların ortak belirtecini ve uygulama adresini girin, sonra aynı belirteci ve proje adresini veritabanına (Vault) kaydedin. Anahtarlar depoya ve sohbete yazılmaz.

```sh
TOKEN=$(openssl rand -hex 32); echo $TOKEN
supabase secrets set DELIVERY_TOKEN=$TOKEN APP_URL=https://uygulama-adresiniz
```

Supabase panelinde SQL Editor'da, `<...>` yerine değerleri yazarak:

```sql
select vault.create_secret('https://<proje>.supabase.co', 'project_url');
select vault.create_secret('<TOKEN değeri>', 'delivery_token');
```

Bu iki değer girilene kadar zamanlanmış işler hiçbir şey yapmaz.

**2. E-posta (Resend).** [resend.com](https://resend.com) hesabı açın, gönderen alan adınızı doğrulayın (Domains), bir API anahtarı oluşturun:

```sh
supabase secrets set RESEND_API_KEY=re_... EMAIL_FROM="Nestor Asistan <bildirim@alanadiniz.com>"
```

**3. Telefon bildirimi (Web Push).** Bir VAPID anahtar çifti üretin (paket gerekmez):

```sh
node -e "const e=require('crypto').createECDH('prime256v1');e.generateKeys();console.log('VAPID_PUBLIC_KEY='+e.getPublicKey('base64url'));console.log('VAPID_PRIVATE_KEY='+e.getPrivateKey('base64url'))"
```

Gizli anahtar yalnızca fonksiyona girer; açık anahtar ayrıca uygulamanın derlemesine (Cloudflare Pages → Settings → Environment variables) `VITE_VAPID_PUBLIC_KEY` olarak eklenir ve uygulama yeniden derlenir:

```sh
supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:destek@alanadiniz.com
```

Kullanıcılar profilde "Bu cihazda aç" ile her cihazı ayrı açar. iPhone'da bildirim için uygulamanın önce ana ekrana eklenmesi gerekir (iOS 16.4 ve sonrası). Anahtar çifti değiştirilirse cihazların yeniden açılması gerekir.

### Yapay zekâ (ilan metni, mesaj taslağı, görüşme özeti)

Portföy sayfasında "İlan metni yaz", talebin eşleşmelerinde "Müşteriye mesaj taslağı", müşteri sayfasında "Görüşmeleri özetle" düğmeleri `ai-assist` fonksiyonunu çağırır; fonksiyon Claude (Anthropic) ile metni yazar. Metin yalnızca taslaktır: danışman okuyup düzeltir, kopyalar ya da (ilan metninde) başlık ve açıklamaya koyar; hiçbir şey kendiliğinden gönderilmez.

Gönderilen bilgiler ekrandakilerle sınırlıdır: telefon, e-posta, açık adres, gizli şartlar (en düşük fiyat, komisyon) ve müşterinin soyadı gönderilmez. Görüşme özetinde danışmanın notları gönderildiği için müşterilere verilen aydınlatma metninde yapay zekâ hizmet sağlayıcısının (Anthropic) adı geçmelidir.

Her kullanıcının aylık hakkı paketten gelir (`plans.limits.ai_requests_per_user_month`: ücretsiz 30, standart 300, pro 1000); metin oluşmazsa hak geri verilir. Kalan hak her taslağın altında, yöneticinin kendi kullanımı "Daha fazla → Ekip" sayfasındaki kullanım kartında görünür.

Kurulum: [Claude Console](https://platform.claude.com)'da bir API anahtarı oluşturun ve yalnızca fonksiyona girin (anahtar depoya, tarayıcıya ve sohbete yazılmaz):

```sh
supabase secrets set ANTHROPIC_API_KEY=...
supabase functions deploy ai-assist
```

Anahtar girilmeden düğmeler "Yapay zekâ henüz kurulmadı" der. Model `claude-opus-5-5`'tir; model bir isteği reddederse aynı istek otomatik olarak başka bir modelle yanıtlanır.

### Belgeler (yer gösterme belgesi, yetki sözleşmesi)

Müşteri sayfasındaki "Belgeler" bölümünden iki belge hazırlanır:

- **Yer gösterme belgesi**: müşteriye gösterilen taşınmazlar (en çok 20) ve süre. Müşterinin eşleşmeleri önde listelenir.
- **Taşınmaz pazarlama yetki sözleşmesi**: mal sahibinin bir taşınmazı için satış ya da kiralama yetkisi, bitiş tarihi, münhasırlık ve hizmet bedeli.

Belge telefonda açılır ve karşı taraf parmağıyla ekrana imzalar. "Yazdır / PDF" düğmesi tarayıcının yazdırma penceresini açar; buradan kâğıda basılır ya da PDF olarak kaydedilir. Belgeler internet yokken de hazırlanıp imzalanır ve bağlantı gelince eşitlenir. İmzalanan belge kilitlenir: içeriği ve imzası sunucuda da değiştirilemez. Her belge paketteki aylık belge sınırından (`plans.limits.forms_per_month`) düşer. Müşteri anonimleştirilirse ona ait belgeler silinir.

Belgenin başlığındaki işletme bilgileri (ticari unvan, yetki belgesi numarası, telefon, adres) yönetici tarafından "Daha fazla → Ekip → Ofis bilgileri" bölümünden girilir.

> **Önemli:** Belge metinleri taslaktır. Taşınmaz Ticareti Hakkında Yönetmelik ve güncel mevzuata uygunluğu kullanılmadan önce bir avukata kontrol ettirilmelidir. Maddeler `apps/web/src/features/documents/templates.ts` dosyasındadır.
