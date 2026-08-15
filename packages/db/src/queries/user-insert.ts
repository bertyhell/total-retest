import pg from 'pg';

export type UserInsertParams = {
	email: string;
	passwordHash: string;
	name: string | null;
	role: string;
}

export type UserInsertResult = {
	id: string;
	email: string;
	name: string | null;
	role: ('admin' | 'member');
	created_at: Date;
}

export async function userInsert(client: pg.Client | pg.Pool | pg.PoolClient, params: UserInsertParams): Promise<UserInsertResult> {
	const sql = `
	INSERT INTO users (email, password_hash, name, role)
	VALUES ($1, $2, $3, $4)
	RETURNING id, email, name, role, created_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.email, params.passwordHash, params.name, params.role] })
		.then(res => mapArrayToUserInsertResult(res.rows[0]));
}

function mapArrayToUserInsertResult(data: any) {
	const result: UserInsertResult = {
		id: data[0],
		email: data[1],
		name: data[2],
		role: data[3],
		created_at: new Date(data[4])
	}
	return result;
}