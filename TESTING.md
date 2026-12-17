# Test standardı

Amaç: her değişiklikte her şeyi değil, değişikliğin dokunduğu katmanı test etmek. Geri kalanını CI yakalar.

## Geliştirirken

Değişikliğin türüne göre yalnızca şunları çalıştırın:

| Değişiklik                                                          | Komut                                                   | Süre     |
| ------------------------------------------------------------------- | ------------------------------------------------------- | -------- |
| Metin, stil, ekran düzeni                                           | `pnpm check:fast`                                       | ~20 sn   |
| Veri katmanı (`apps/web/src/data`), `packages/shared`, iş kuralları | `pnpm check:fast && pnpm test`                          | ~30 sn   |
| Migration veya RLS (`supabase/`)                                    | `pnpm exec supabase db reset && pnpm test:rls`          | ~1 dk    |
| Bir kullanıcı akışı (form, senkron, giriş)                          | `pnpm test:e2e --project=chromium e2e/<ilgili>.spec.ts` | 10–40 sn |

Uçtan uca testler yerel bir Supabase ister (`supabase start`).

## Push'tan önce

Her push'tan önce, birkaç saniyelik denetimi bir kez çalıştırın:

```bash
pnpm check:fast
```

Tip denetimi, lint ve biçim kontrolünü yapar. Bunlardan birinde düşen bir CI, dakikalar kaybettirir.

## Yerelde çalıştırılmayanlar

Bunlar CI'ın işidir:

- Uçtan uca testlerin tamamı
- WebKit ve mobil projeler
- Küçük bir değişiklikten sonra bütün testlerin baştan çalıştırılması

## CI

| Ne zaman                 | Ne çalışır                                                                             |
| ------------------------ | -------------------------------------------------------------------------------------- |
| Her PR                   | Lint, tip, birim testler · veritabanı testleri · uçtan uca testler (yalnızca Chromium) |
| `main`'e her birleştirme | Yukarıdakiler + uçtan uca testler WebKit, Android ve iOS'ta                            |

Safari'ye özgü bir hata bu yüzden ancak birleştirmeden sonra görünebilir. `main`'de kırmızı bir uçtan uca test, bir sonraki işten önce düzeltilir.
