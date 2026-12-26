import Joi from 'joi';

export const DEFAULT_FAQS = {
  revision: 0,
  items: [
    {
      title: 'Penggantian lauk',
      question: 'Apakah ada lauk pengganti untuk alergi atau kalau kurang suka? Kapan konfirmasinya?',
      answer: 'Untuk katering harian, pilihan lauk pengganti mengikuti menu hari itu, baik karena alergi maupun kurang suka. Bisa konfirmasi H-1 (sehari sebelumnya).',
      enabled: true,
    },
    {
      title: 'Jam pengiriman',
      question: 'Jam berapa pengiriman makan pagi dan sore?',
      answer: 'Pengiriman makan pagi pukul 06.00-07.00 WIB, dan makan sore pukul 17.00-18.00 WIB.',
      enabled: true,
    },
    {
      title: 'Pengambilan di asrama',
      question: 'Apakah bisa antar ke asrama IPB dan di mana ambilnya?',
      answer: 'Bisa, kami sudah memiliki loker pengantaran di asrama IPB.',
      enabled: true,
    },
    {
      title: 'Ongkir luar asrama',
      question: 'Apakah pengantaran ke kos atau luar IPB dikenakan ongkir?',
      answer: 'Ya, lokasi di luar asrama IPB dikenakan ongkir sesuai jarak dan jumlah pesanan. Hubungi admin untuk cek tarif.',
      enabled: true,
    },
    {
      title: 'Perubahan menu mingguan',
      question: 'Apakah menu makanan berubah setiap hari?',
      answer: 'Menu berbeda setiap hari dan diinformasikan setiap minggu.',
      enabled: true,
    },
  ],
};

const text = (limit) => Joi.string().trim().min(1).max(limit).pattern(/^[^<>\p{Cc}]+$/u).required();
const same = (key) => (a, b) => a[key].toLowerCase() === b[key].toLowerCase();
export const faqItems = Joi.array().max(10).items(Joi.object({
  title: text(60), question: text(200), answer: text(400), enabled: Joi.boolean().strict().required(),
})).unique(same('title')).unique(same('question')).required();

export const previewSchema = Joi.object({ question: text(400), faqs: faqItems }).required();

export function activeFaqs(config = DEFAULT_FAQS) {
  const { value, error } = faqItems.validate(config?.items);
  return error ? [] : value.filter((item) => item.enabled);
}
