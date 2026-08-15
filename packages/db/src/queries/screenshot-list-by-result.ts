import pg from 'pg';

export type ScreenshotListByResultParams = {
	resultId: string;
}

export type ScreenshotListByResultResult = {
	id: string;
	step_index: number;
	kind: ('actual' | 'diff');
	path: string;
	width: number | null;
	height: number | null;
	sha256: string;
	diff_pixels: number | null;
	diff_ratio: number | null;
}

export async function screenshotListByResult(client: pg.Client | pg.Pool | pg.PoolClient, params: ScreenshotListByResultParams): Promise<ScreenshotListByResultResult[]> {
	const sql = `
	SELECT id, step_index, kind, path, width, height, sha256, diff_pixels, diff_ratio
	FROM screenshots WHERE result_id = $1 ORDER BY step_index, kind
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.resultId] })
		.then(res => res.rows.map(row => mapArrayToScreenshotListByResultResult(row)));
}

function mapArrayToScreenshotListByResultResult(data: any) {
	const result: ScreenshotListByResultResult = {
		id: data[0],
		step_index: data[1],
		kind: data[2],
		path: data[3],
		width: data[4],
		height: data[5],
		sha256: data[6],
		diff_pixels: data[7],
		diff_ratio: data[8]
	}
	return result;
}