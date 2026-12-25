// A source location is relative to the selected repository and always one-based.
export type Site = { file: string; line: number };
export type NativeFile = { file: string; text: string; added: number[] };
export type UI = Site & {
  kind:
    | 'title'
    | 'text'
    | 'button'
    | 'input'
    | 'switch'
    | 'tab'
    | 'image'
    | 'row'
    | 'icon'
    | 'label'
    | 'other';
  text: string;
  id?: string;
  container?: string;
  group?: string;
  selected?: boolean;
  disabledAfter?: boolean;
  fontSize?: number;
  color?: string;
  background?: string;
  bold?: boolean;
  condition?: string;
  resource?: Site;
  icon?: string;
};
export type Transition = {
  action: UI;
  result: UI;
  via: Site;
  before?: UI;
  assertion?: Site;
  destination?: string;
  durationMs?: number;
  kind?: 'toggle' | 'navigate' | 'reveal' | 'replace' | 'modal' | 'select';
};
export type Extraction = {
  elements: UI[];
  transitions: Transition[];
  colors?: string[];
  warnings?: string[];
};
