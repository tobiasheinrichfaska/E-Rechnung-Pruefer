import { STAND_IDS } from '../logic/stand';
import type { StandId } from '../logic/stand';
import { TEXTS } from '../logic/texts';

/** Which state of the rules to check against, with what that means underneath. */
export function StandWahl({
  stand,
  disabled,
  onChange,
}: {
  stand: StandId;
  disabled: boolean;
  onChange: (stand: StandId) => void;
}) {
  return (
    <fieldset className="stand-wahl">
      <legend>{TEXTS.standLegend}</legend>
      <div className="stand-optionen">
        {STAND_IDS.map((id) => (
          <label key={id}>
            <input
              type="radio"
              name="stand"
              value={id}
              checked={stand === id}
              // not `disabled`: the focused radio button would lose the focus during a check
              aria-disabled={disabled}
              onChange={() => {
                if (!disabled) onChange(id);
              }}
            />
            {TEXTS.standName[id]}
          </label>
        ))}
      </div>
      <p className="hint" data-testid="stand-hinweis">
        {TEXTS.standNote[stand]}
      </p>
    </fieldset>
  );
}
