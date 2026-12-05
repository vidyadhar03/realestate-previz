import { perform } from '../nav/controller';
import { useNav } from '../nav/navStore';
import { IconArrow } from './icons';
import css from './screens.module.css';
import ui from './ui.module.css';

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={css.brand} data-compact={compact}>
      <span className={css.brandName}>THE GRAND</span>
      <span className={css.brandRule} />
      <span className={css.brandSub}>HOTEL · MARINA</span>
    </div>
  );
}

/** Screen 1: the hotel exterior with master / side / aerial viewpoints. */
export function ExteriorUI() {
  const manifest = useNav((s) => s.manifest)!;
  const node = useNav((s) => s.node);
  const def = manifest.nodes[node];
  const views = def.actions.filter((a) => a.id.startsWith('view.'));
  const explore = def.actions.find((a) => a.id === 'explore');

  return (
    <>
      <header className={css.top}>
        <Brand />
      </header>
      <footer className={css.bottom}>
        <p className={`${css.tagline} ${ui.riseIn}`}>A waterfront address above the marina</p>
        <nav className={css.views} aria-label="Viewpoints" data-hit>
          {views.map((a) => {
            const current = a.route.length === 0;
            return (
              <button
                key={a.id}
                className={css.view}
                data-current={current}
                aria-current={current ? 'true' : undefined}
                onClick={() => !current && perform(a.id)}
              >
                {a.label}
              </button>
            );
          })}
        </nav>
        {explore && (
          <button className={`${ui.btn} ${ui.outline} ${css.explore}`} onClick={() => perform('explore')}>
            {explore.label}
            <IconArrow className={ui.arrow} />
          </button>
        )}
      </footer>
    </>
  );
}
