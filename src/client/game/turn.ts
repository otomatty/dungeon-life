// Phones are played on their side. When a phone is held upright, or its screen will not turn,
// the whole page is drawn turned a quarter clockwise (see style.css), so the long side of the
// screen is always the width of the game. The player then turns the phone, not the page.
//
// This module has no rendering dependencies, so it can be unit-tested.

export interface Size {
	width: number;
	height: number;
}

/** The size the game has to fill, given the size of the real screen. */
export function playArea(screen: Size, turned: boolean): Size {
	return turned ? { width: screen.height, height: screen.width } : screen;
}

/**
 * Where a point of the real screen (a touch) lies in the game's own, turned, coordinates.
 * The top right corner of the screen is the top left corner of the game.
 */
export function toPlayArea(x: number, y: number, screen: Size, turned: boolean): { x: number; y: number } {
	return turned ? { x: y, y: screen.width - x } : { x, y };
}
