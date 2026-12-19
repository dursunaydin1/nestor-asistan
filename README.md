# Nestor Asistan

**Emlakçının asistanı.** Emlak ofisleri için telefondan, sahada ve internet olmadan da çalışan portföy, müşteri ve talep yönetimi; talep ile mülkü otomatik eşleştirme; hatırlatmalar; vitrin, QR ve belgeler; yapay zekâ destekli öneri, özet ve taslaklar.

> Durum: geliştirme başlangıcı (M0). Pilot hedefi: 22 Şubat 2027.

## Belgeler

Ürün ve planlama belgeleri bu depoda yayımlanmaz.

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
```

İl / ilçe / mahalle verisi `db push` ile gelir (kaynak: [scripts/import-regions](scripts/import-regions/README.md)).

### E-posta bildirimleri (Resend)

Kullanıcı profilinde e-postayı açınca eşleşme ve uyarılar e-postayla da gider; sessiz saatlerde sabahı bekler. Veritabanı her dakika zamanı gelen e-posta var mı bakar, varsa `deliver-email` fonksiyonunu çağırır; fonksiyon Resend ile gönderir. Bir e-posta en çok 5 kez denenir, iki günden eski bildirimler gönderilmez, uygulamada okunan bildirim e-postayla gitmez. E-postalarda müşteri adı ve telefon yer almaz.

1. [resend.com](https://resend.com) hesabı açın, gönderen alan adınızı doğrulayın (Domains) ve bir API anahtarı oluşturun.
2. Fonksiyonun gizli değerlerini girin (anahtarlar depoya ve sohbete yazılmaz):

   ```sh
   TOKEN=$(openssl rand -hex 32)
   supabase secrets set RESEND_API_KEY=re_... EMAIL_FROM="Nestor Asistan <bildirim@alanadiniz.com>" APP_URL=https://uygulama-adresiniz EMAIL_DELIVERY_TOKEN=$TOKEN
   ```

3. Aynı belirteci ve proje adresini veritabanına (Vault) kaydedin. Supabase panelinde SQL Editor'da, `<...>` yerine değerleri yazarak çalıştırın:

   ```sql
   select vault.create_secret('https://<proje>.supabase.co', 'project_url');
   select vault.create_secret('<TOKEN değeri>', 'email_delivery_token');
   ```

Bu iki değer girilene kadar zamanlanmış iş hiçbir şey yapmaz. Gönderim sonucu `notifications` tablosundaki `email_sent_at` ve `email_error` sütunlarında görünür.
