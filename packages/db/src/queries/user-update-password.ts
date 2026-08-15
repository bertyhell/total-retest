import pg from 'pg';

export type UserUpdatePasswordData = {
	passwordHash: string;
}

export type UserUpdatePasswordParams = {
	id: string;
}

export type UserUpdatePasswordResult = {
	id: string;
}

export async function userUpdatePassword(client: pg.Client | pg.Pool | pg.PoolClient, data: UserUpdatePasswordData, params: UserUpdatePasswordParams): Promise<UserUpdatePasswordResult> {
	const sql = `
	UPDATE users SET password_hash = $1, updated_at = now()
	WHERE id = $2
	RETURNING id
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [data.passwordHash, params.id] })
		.then(res => mapArrayToUserUpdatePasswordResult(res.rows[0]));
}

function mapArrayToUserUpdatePasswordResult(data: any) {
	const result: UserUpdatePasswordResult = {
		id: data[0]
	}
	return result;
}