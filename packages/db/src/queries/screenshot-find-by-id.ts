import pg from 'pg';

export type ScreenshotFindByIdParams = {
	id: string;
}

export type ScreenshotFindByIdResult = {
	id: string;
	result_id: string;
	step_index: number;
	kind: ('actual' | 'diff');
	path: string;
	width: number | null;
	height: number | null;
	sha256: string;
	diff_ratio: number | null;
}

export async function screenshotFindById(client: pg.Client | pg.Pool | pg.PoolClient, params: ScreenshotFindByIdParams): Promise<ScreenshotFindByIdResult[]> {
	const sql = `
	SELECT id, result_id, step_index, kind, path, width, height, sha256, diff_ratio
	FROM screenshots WHERE id = $1
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.id] })
		.then(res => res.rows.map(row => mapArrayToScreenshotFindByIdResult(row)));
}

function mapArrayToScreenshotFindByIdResult(data: any) {
	const result: ScreenshotFindByIdResult = {
		id: data[0],
		result_id: data[1],
		step_index: data[2],
		kind: data[3],
		path: data[4],
		width: data[5],
		height: data[6],
		sha256: data[7],
		diff_ratio: data[8]
	}
	return result;
}