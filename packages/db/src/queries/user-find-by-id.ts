import pg from 'pg';

export type UserFindByIdParams = {
	id: string;
}

export type UserFindByIdResult = {
	id: string;
	email: string;
	password_hash: string;
	name: string | null;
	role: ('admin' | 'member');
	created_at: Date;
}

export async function userFindById(client: pg.Client | pg.Pool | pg.PoolClient, params: UserFindByIdParams): Promise<UserFindByIdResult | null> {
	const sql = `
	SELECT id, email, password_hash, name, role, created_at
	FROM users
	WHERE id = $1
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.id] })
		.then(res => res.rows.length > 0 ? mapArrayToUserFindByIdResult(res.rows[0]) : null);
}

function mapArrayToUserFindByIdResult(data: any) {
	const result: UserFindByIdResult = {
		id: data[0],
		email: data[1],
		password_hash: data[2],
		name: data[3],
		role: data[4],
		created_at: new Date(data[5])
	}
	return result;
}