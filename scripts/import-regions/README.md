# Bölge verisi içe aktarma

İl / ilçe / mahalle kaynağını (F0-8) SQL dosyasına çevirir. Tablolar M1 adım 3 ile geldi (`provinces`, `districts`, `neighborhoods`); çıktı tekrar çalıştırılabilir, aynı kodlu satırların adı güncellenir.

## Kaynak (F0-8 kararı)

[TurkiyeAPI](https://github.com/ubeydeozdmr/turkiye-api) 2025 veri seti: 81 il, 973 ilçe, 32.279 mahalle, 18.183 köy. Lisans MIT (Copyright (c) 2022-2026 Ubeyde Emir Özdemir); veri TÜİK MEDAS ve PTT posta kodu verisinden derlenmiş. Kullanılan sürüm `a0ad8351cb52153e7a92aa7ba9a5bc1e3294da8d`.

- Kodlar kaynağın kendi kodları (il kodu = plaka). Köy kodları mahallelerle çakıştığı için köylere `1000000` eklenir ve adlarına ` Köyü` yazılır; aynı ilçede aynı adlı köy ile mahalle böylece ayrılır.
- Kaynaktaki `Kuva-İ Milliye` gibi büyük harfli ekler `Kuva-i Milliye` olarak düzeltilir.
- Sonuç `supabase/migrations/20261219090000_regions_data.sql`; canlıya `supabase db push` ile gider.

### Yeniden üretme

Yeni bir veri seti çıktığında yeni bir migration üretin (eskisini değiştirmeyin) ve istemcide `apps/web/src/data/sync.ts` içindeki `regionsKey` değerini artırın; cihazlar eski listeyi silip yenisini çeker. Kaldırılan bir kod, ona bağlı portföy veya talep varsa yabancı anahtar hatası verir; böyle bir durumda kodu silmek yerine eşlemek gerekir.

```sh
git clone --depth 1 https://github.com/ubeydeozdmr/turkiye-api /tmp/turkiye-api
node scripts/import-regions/from-turkiye-api.ts /tmp/turkiye-api/datasets /tmp/regions.csv
pnpm regions:import /tmp/regions.csv supabase/migrations/<zaman>_regions_data.sql --migration "--note=Source: ..."
```

```sh
pnpm regions:import <girdi.csv> <çıktı.sql> [--force] [--migration] [--note=<metin>]
```

## CSV biçimi

- UTF-8, virgülle ayrılmış, ilk satır başlık. Her satır bir mahalle.
- Başlık tam olarak: `il_kodu,il,ilce_kodu,ilce,mahalle_kodu,mahalle`
- Kodlar pozitif tam sayı ve kendi düzeyinde benzersiz. Aynı il/ilçe kodu her satırda aynı adla geçer.
- Adlar kaynaktaki gibi kalır. Arama için `ad_normalize` alanı Türkçe kurallarla (`tr-TR`) üretilir.

Örnek: [fixtures/sample.csv](fixtures/sample.csv)

## Güvenlik

- Hata varsa çıktı yazılmaz; hatalar satır numarasıyla listelenir.
- Var olan çıktı dosyasının üzerine yalnızca `--force` ile yazılır.
- `--migration`: `begin`/`commit` yazılmaz (migration aracı zaten tek işlemde çalıştırır) ve dosya her migration'daki yetki sıfırlamasıyla biter.
