import pg from 'pg';

export type UserCountResult = {
	total: number;
}

export async function userCount(client: pg.Client | pg.Pool | pg.PoolClient): Promise<UserCountResult | null> {
	const sql = `
	SELECT count(*)::int AS total FROM users
	
	`
	return client.query({ text: sql, rowMode: 'array' })
		.then(res => res.rows.length > 0 ? mapArrayToUserCountResult(res.rows[0]) : null);
}

function mapArrayToUserCountResult(data: any) {
	const result: UserCountResult = {
		total: data[0]
	}
	return result;
}