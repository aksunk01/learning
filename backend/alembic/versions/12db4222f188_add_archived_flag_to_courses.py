"""add archived flag to courses

Revision ID: 12db4222f188
Revises: c9d4e7a1b2f8
Create Date: 2026-12-28 13:35:32.737505

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '12db4222f188'
down_revision: Union[str, Sequence[str], None] = 'c9d4e7a1b2f8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('courses', sa.Column('archived', sa.Boolean(), server_default='false', nullable=False))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('courses', 'archived')
