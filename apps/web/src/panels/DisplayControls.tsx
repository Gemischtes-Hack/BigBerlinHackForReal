import { Popover, Switch, ToggleGroup } from 'radix-ui';
import { SlidersIcon } from '../ui/icons.tsx';
import { usePreferences, type Basemap, type ThemePreference } from '../ui/hooks.ts';
import { BASEMAP_OPTIONS } from '../map/basemaps.ts';

type Preferences = ReturnType<typeof usePreferences>;

/**
 * Layer and appearance controls at the top right. 3D and slope views belong
 * to the terrain-world change and are not offered here.
 */
function LayerToggle({ preferences, className }: { preferences: Preferences; className: string }) {
  return (
    <ToggleGroup.Root
      className={className}
      type="single"
      aria-label="Kartenebene"
      value={preferences.basemap}
      onValueChange={(value) => {
        // Radix reports an empty string when the active item is pressed again.
        if (value) preferences.setBasemap(value as Basemap);
      }}
    >
      {BASEMAP_OPTIONS.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          className="segment"
          value={option.value}
          title={option.description}
          aria-description={option.description}
        >
          {option.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}

interface DisplayControlsProps {
  preferences: Preferences;
  /** False on the plain map, which has no layers to choose from. */
  mapHasLayers: boolean;
  /** On narrow screens the layer choice moves into the popover to keep the map free. */
  compact: boolean;
}

export function DisplayControls({ preferences, mapHasLayers, compact }: DisplayControlsProps) {
  return (
    <div className="display-controls">
      {mapHasLayers && !compact && <LayerToggle preferences={preferences} className="segmented panel" />}

      {mapHasLayers && compact && <Popover.Root>
        <Popover.Trigger className="icon-button panel display-trigger" aria-label="Kartenebene">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5" />
          </svg>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content className="panel popover" align="end" sideOffset={8}>
            <LayerToggle preferences={preferences} className="segmented segmented-full basemap-grid" />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>}
    </div>
  );
}

export function AppearanceMenu() {
  const preferences = usePreferences();
  return (
    <Popover.Root>
      <Popover.Trigger className="shell-appearance" aria-label="Darstellung">
        <SlidersIcon />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="panel popover shell-appearance-popover" align="end" sideOffset={8}>
          <h2 className="popover-title">Darstellung</h2>
            <ToggleGroup.Root
              className="segmented segmented-full"
              type="single"
              aria-label="Farbschema"
              value={preferences.themePreference}
              onValueChange={(value) => {
                if (value) preferences.setThemePreference(value as ThemePreference);
              }}
            >
              <ToggleGroup.Item className="segment" value="system">
                System
              </ToggleGroup.Item>
              <ToggleGroup.Item className="segment" value="light">
                Hell
              </ToggleGroup.Item>
              <ToggleGroup.Item className="segment" value="dark">
                Dunkel
              </ToggleGroup.Item>
            </ToggleGroup.Root>
            <label className="switch-row">
              <span>
                Deckende Tafeln
                <small>Ohne Durchscheinen der Karte, wenn Text schwer lesbar ist</small>
              </span>
              <Switch.Root className="switch" checked={preferences.opaquePanels} onCheckedChange={preferences.setOpaquePanels}>
                <Switch.Thumb className="switch-thumb" />
              </Switch.Root>
            </label>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
