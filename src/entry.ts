import './style.css';
import { loadCourseCatalog } from './data/courseLoader';

const params = new URLSearchParams(location.search);
const resort = params.get('resort');
const roundId = params.get('round');

async function start() {
  const catalog = await loadCourseCatalog();
  const matched = resort ? catalog.find((c) => c.id === resort) : undefined;

  if (matched) {
    document.querySelector('#intro')?.remove();
    document.querySelector('#app')?.removeAttribute('hidden');
    const { bootCourse } = await import('./main');
    await bootCourse(matched.id, roundId);
    return;
  }

  const container = document.getElementById('destinations');
  if (!container) return;
  container.innerHTML = '';
  const cardEls: HTMLAnchorElement[] = [];
  for (const item of catalog) {
    const a = document.createElement('a');
    a.href = `?resort=${encodeURIComponent(item.id)}`;
    a.style.setProperty('--photo', `url('${item.cover}')`);
    a.innerHTML = `
      <small>${item.locationTag}</small>
      <strong>${item.name}</strong>
      <span>${item.summary}</span>
    `;
    container.append(a);
    cardEls.push(a);
  }

  // Lazy-load live orbiting 3D diorama previews for all intro course cards
  const { mountIntroPreviews } = await import('./introPreview');
  mountIntroPreviews(catalog, cardEls);
}

start().catch((err) => {
  console.error(err);
  const container = document.getElementById('destinations');
  if (container) container.textContent = `코스 목록 로드 오류: ${err.message}`;
});
