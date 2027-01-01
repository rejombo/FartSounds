"""Add Telegram bot storage and DM linking columns

Revision ID: 0002_telegram_integration
Revises: 0001_initial_schema
Create Date: 2027-01-01 23:30:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0002_telegram_integration"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("telegram_chat_id", sa.String(length=64), nullable=True))
    op.add_column("users", sa.Column("telegram_username", sa.String(length=64), nullable=True))
    op.add_column("users", sa.Column("telegram_link_code", sa.String(length=64), nullable=True))
    op.create_index("ix_users_telegram_chat_id", "users", ["telegram_chat_id"], unique=True)
    op.create_index("ix_users_telegram_link_code", "users", ["telegram_link_code"], unique=True)

    op.add_column("tracks", sa.Column("telegram_file_id", sa.Text(), nullable=True))
    op.add_column("tracks", sa.Column("telegram_chat_id", sa.String(length=64), nullable=True))
    op.add_column("tracks", sa.Column("telegram_message_id", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("tracks", "telegram_message_id")
    op.drop_column("tracks", "telegram_chat_id")
    op.drop_column("tracks", "telegram_file_id")

    op.drop_index("ix_users_telegram_link_code", table_name="users")
    op.drop_index("ix_users_telegram_chat_id", table_name="users")
    op.drop_column("users", "telegram_link_code")
    op.drop_column("users", "telegram_username")
    op.drop_column("users", "telegram_chat_id")
