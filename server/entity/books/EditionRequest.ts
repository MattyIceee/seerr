import { MediaRequestStatus } from '@server/constants/media';
import { MediaRequest } from '@server/entity/MediaRequest';
import { DbAwareColumn, resolveDbType } from '@server/utils/DbColumnHelper';
import {
  Column,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity()
class EditionRequest {
  @PrimaryGeneratedColumn()
  public id: number;

  @Column({ type: 'varchar' })
  public format: 'audiobook' | 'ebook';

  @Column({ nullable: true, type: 'int' })
  public hardcoverEditionId?: number | null;

  @Column({ nullable: true, type: 'varchar' })
  public asin?: string | null;

  /** The nabus request, for an audiobook requested by ASIN only. Others keep it on their Edition. */
  @Column({ nullable: true, type: 'int' })
  public externalServiceId?: number | null;

  @Column({ nullable: true, type: 'int' })
  public serviceId?: number | null;

  @Column({ type: 'int', default: MediaRequestStatus.PENDING })
  public status: MediaRequestStatus;

  @ManyToOne(() => MediaRequest, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @Index()
  public request: MediaRequest;

  @DbAwareColumn({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  public createdAt: Date;

  @UpdateDateColumn({
    type: resolveDbType('datetime'),
    default: () => 'CURRENT_TIMESTAMP',
  })
  public updatedAt: Date;

  constructor(init?: Partial<EditionRequest>) {
    Object.assign(this, init);
  }
}

export default EditionRequest;
