import pg from 'pg';

export type UserFindByEmailParams = {
	email: string;
}

export type UserFindByEmailResult = {
	id: string;
	email: string;
	password_hash: string;
	name: string | null;
	role: ('admin' | 'member');
	created_at: Date;
}

export async function userFindByEmail(client: pg.Client | pg.Pool | pg.PoolClient, params: UserFindByEmailParams): Promise<UserFindByEmailResult[]> {
	const sql = `
	SELECT id, email, password_hash, name, role, created_at
	FROM users
	WHERE lower(email) = lower($1)
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.email] })
		.then(res => res.rows.map(row => mapArrayToUserFindByEmailResult(row)));
}

function mapArrayToUserFindByEmailResult(data: any) {
	const result: UserFindByEmailResult = {
		id: data[0],
		email: data[1],
		password_hash: data[2],
		name: data[3],
		role: data[4],
		created_at: new Date(data[5])
	}
	return result;
}