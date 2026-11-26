import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import {
  computeSectionScrollTargetTop,
  DEFAULT_HEADER_HEIGHT_PX,
  resolveAnchorScrollBehavior,
} from '../utils/uxPolish';

const scrollPositions = new Map<string, number>();

function getLiveHeaderHeight(): number {
  if (typeof document === 'undefined') return DEFAULT_HEADER_HEIGHT_PX;
  const header = document.querySelector('header');
  if (header) {
    const h = header.getBoundingClientRect().height;
    if (h > 0) return h;
  }
  const cssVal = parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--header-height')
  );
  return Number.isFinite(cssVal) && cssVal > 0 ? cssVal : DEFAULT_HEADER_HEIGHT_PX;
}

function getPreferredScrollBehavior(): ScrollBehavior {
  return resolveAnchorScrollBehavior();
}

function getPendingRevealTranslateY(element: HTMLElement): number {
  const revealSection = element.closest('[data-section-reveal]');
  if (!revealSection) return 0;
  const revealInner = revealSection.firstElementChild as HTMLElement | null;
  if (!revealInner) return 0;
  const transform = getComputedStyle(revealInner).transform;
  if (!transform || transform === 'none') return 0;
  try {
    const matrix = new DOMMatrix(transform);
    return Number.isFinite(matrix.m42) ? matrix.m42 : 0;
  } catch {
    return 0;
  }
}

function scrollElementWithHeaderOffset(targetId: string, behavior: ScrollBehavior): boolean {
  const element = document.getElementById(targetId);
  if (!element) return false;

  const rect = element.getBoundingClientRect();
  const settledElementTop = rect.top - getPendingRevealTranslateY(element);
  const top = computeSectionScrollTargetTop({
    elementTopInViewport: settledElementTop,
    currentScrollY: window.scrollY,
    headerHeightPx: getLiveHeaderHeight(),
    extraGapPx: 16,
  });

  window.scrollTo({ top, left: 0, behavior });
  return true;
}

/**
 * ScrollToTop
 * - Preserva e restaura a posição de rolagem ao navegar pelo histórico (Voltar/Avançar -> POP).
 * - Em links de âncora (#hash), inclusive cliques repetidos na mesma página, posiciona instantaneamente
 *   na seção alvo descontando dinamicamente a altura real do Header fixo.
 * - Força o scroll para o topo apenas em navegações (PUSH / REPLACE) entre rotas distintas.
 */
export const ScrollToTop: React.FC = () => {
  const location = useLocation();
  const navigationType = useNavigationType();
  const prevPathnameRef = useRef<string>(location.pathname);
  const activeKeyRef = useRef<string>(location.key || location.pathname);

  // Registra a posição de scroll da entrada atual do histórico de forma passiva
  useEffect(() => {
    activeKeyRef.current = location.key || location.pathname;

    const handleScroll = () => {
      scrollPositions.set(activeKeyRef.current, window.scrollY);
      scrollPositions.set(location.pathname, window.scrollY);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, [location.key, location.pathname]);

  // Intercepta cliques em âncoras locais (#secao) para garantir posicionamento imediato e offset exato
  // mesmo quando o hash já está presente na URL
  useEffect(() => {
    const handleAnchorClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      const anchor = target?.closest('a[href^="#"]') as HTMLAnchorElement | null;
      if (!anchor) return;

      const href = anchor.getAttribute('href');
      if (!href || href === '#') return;

      const targetId = decodeURIComponent(href.slice(1));
      if (!targetId || !document.getElementById(targetId)) return;

      event.preventDefault();
      if (window.location.hash !== href) {
        window.history.pushState(null, '', href);
      }
      scrollElementWithHeaderOffset(targetId, getPreferredScrollBehavior());
    };

    document.addEventListener('click', handleAnchorClick);
    return () => {
      document.removeEventListener('click', handleAnchorClick);
    };
  }, []);

  useEffect(() => {
    const key = location.key || location.pathname;
    const isDistinctRoute = prevPathnameRef.current !== location.pathname;
    prevPathnameRef.current = location.pathname;

    // 1. Se houver hash na URL, posiciona até o elemento correspondente descontando o Header fixo
    if (location.hash) {
      const targetId = decodeURIComponent(location.hash.replace(/^#/, ''));
      const behavior = getPreferredScrollBehavior();

      if (!scrollElementWithHeaderOffset(targetId, behavior)) {
        let timerId: number | null = null;
        const rafId = requestAnimationFrame(() => {
          if (!scrollElementWithHeaderOffset(targetId, behavior)) {
            timerId = window.setTimeout(() => {
              scrollElementWithHeaderOffset(targetId, behavior);
            }, 30);
          }
        });
        return () => {
          cancelAnimationFrame(rafId);
          if (timerId !== null) window.clearTimeout(timerId);
        };
      }
      return;
    }

    // 2. Navegação pelo histórico (Voltar / Avançar -> POP): preserva/restaura a posição anterior
    if (navigationType === 'POP') {
      const savedY = scrollPositions.get(key) ?? scrollPositions.get(location.pathname);
      if (typeof savedY === 'number') {
        requestAnimationFrame(() => {
          window.scrollTo({ top: savedY, left: 0, behavior: 'instant' });
        });
      }
      return;
    }

    // 3. Apenas navegações entre rotas distintas (mudança de pathname) forçam o scroll para o topo
    if (isDistinctRoute) {
      window.scrollTo({
        top: 0,
        left: 0,
        behavior: 'instant',
      });
    }
  }, [location.pathname, location.hash, location.key, navigationType]);

  return null;
};

